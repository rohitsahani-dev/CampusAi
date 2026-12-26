import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { getRequiredDatabaseUrl, resolveSslConfig } from './pg.ts';

const { Client } = pg;

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

export async function canRunMigrations(): Promise<{ allowed: boolean; currentUser: string; reason?: string }> {
  const connectionString = getRequiredDatabaseUrl(true);
  const client = new Client({
    connectionString,
    ssl: resolveSslConfig(connectionString),
  });
  await client.connect();
  try {
    const res = await client.query<{
      current_user: string;
      can_create_schema: boolean;
      rolcreaterole: boolean;
      rolsuper: boolean;
    }>(`
      SELECT
        current_user,
        has_schema_privilege(current_user, 'public', 'CREATE') AS can_create_schema,
        r.rolcreaterole,
        r.rolsuper
      FROM pg_roles r
      WHERE r.rolname = current_user
    `);
    const row = res.rows[0];
    if (!row) {
      return { allowed: false, currentUser: 'unknown', reason: 'Could not inspect current PostgreSQL role.' };
    }
    const allowed = Boolean(row.can_create_schema || row.rolsuper);
    return {
      allowed,
      currentUser: row.current_user,
      reason: allowed
        ? undefined
        : `Role "${row.current_user}" does not have CREATE privilege on schema public. Run "npm run db:migrate" using DATABASE_URL_UNPOOLED.`,
    };
  } finally {
    await client.end();
  }
}

export async function runMigrations(): Promise<MigrationResult> {
  const connectionString = getRequiredDatabaseUrl(true);
  const usingUnpooled = Boolean(process.env.DATABASE_URL_UNPOOLED?.trim());
  if (!usingUnpooled) {
    console.warn('Note: DATABASE_URL_UNPOOLED is not set; using DATABASE_URL for migrations.');
  }

  const client = new Client({
    connectionString,
    ssl: resolveSslConfig(connectionString),
  });

  await client.connect();
  const applied: string[] = [];
  const skipped: string[] = [];

  try {
    const privRes = await client.query<{
      current_user: string;
      can_create_schema: boolean;
      rolsuper: boolean;
    }>(`
      SELECT
        current_user,
        has_schema_privilege(current_user, 'public', 'CREATE') AS can_create_schema,
        r.rolsuper
      FROM pg_roles r
      WHERE r.rolname = current_user
    `);
    const priv = privRes.rows[0];
    if (!priv?.can_create_schema && !priv?.rolsuper) {
      const isCliEntry = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
      const msg = `Skipping DDL migrations under non-owner runtime role "${priv?.current_user || 'unknown'}". Run "npm run db:migrate" with DATABASE_URL_UNPOOLED.`;
      if (isCliEntry) {
        throw new Error(msg);
      }
      console.log(msg);
      return { applied, skipped };
    }

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const migrationsDir = path.resolve(process.cwd(), 'migrations');
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    if (files.length === 0) {
      console.log('No migration files found.');
      return { applied, skipped };
    }

    const appliedRes = await client.query<{ version: string; checksum: string }>(
      'SELECT version, checksum FROM schema_migrations'
    );
    const appliedMap = new Map(appliedRes.rows.map((r) => [r.version, r.checksum]));

    for (const file of files) {
      const fullPath = path.join(migrationsDir, file);
      const sql = fs.readFileSync(fullPath, 'utf8');
      const checksum = crypto.createHash('sha256').update(sql).digest('hex');

      const existingChecksum = appliedMap.get(file);
      if (existingChecksum) {
        if (existingChecksum !== checksum) {
          throw new Error(
            `Checksum mismatch for already-applied migration "${file}". Create a new sequential migration file instead of modifying applied history.`
          );
        }
        console.log(`[skip] ${file} (already applied)`);
        skipped.push(file);
        continue;
      }

      console.log(`[apply] ${file}...`);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)',
          [file, checksum]
        );
        await client.query('COMMIT');
        applied.push(file);
        console.log(`[done] ${file}`);
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw err;
      }
    }

    console.log(`Migrations complete. Applied: ${applied.length}, skipped: ${skipped.length}.`);
    return { applied, skipped };
  } finally {
    await client.end();
  }
}

const isCliEntry = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isCliEntry) {
  runMigrations().catch((err) => {
    console.error('Migration failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
