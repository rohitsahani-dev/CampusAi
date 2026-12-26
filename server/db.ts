import crypto from 'node:crypto';
import type pg from 'pg';
import {
  getPool,
  query,
  withClient,
  withTransaction,
  checkDatabaseHealth,
  closePool,
  isDatabaseConfigured,
  validateRuntimeEnv,
  serializeInstitution,
  serializeRecordWithDemo,
  formatPgVector,
  boolToInt,
  boolOrNullToInt,
  toNumber,
  toJsonString,
  toIsoString,
} from './pg.ts';

export {
  getPool,
  query,
  withClient,
  withTransaction,
  checkDatabaseHealth,
  closePool,
  isDatabaseConfigured,
  validateRuntimeEnv,
  serializeInstitution,
  serializeRecordWithDemo,
  formatPgVector,
  boolToInt,
  boolOrNullToInt,
  toNumber,
  toJsonString,
  toIsoString,
};

export const ALLOWED_PERMISSIONS = new Set([
  'overview:read',
  'inquiries:read',
  'inquiries:write',
  'students:read',
  'students:write',
  'knowledge:read',
  'knowledge:write',
  'analytics:read',
  'automations:write',
  'team:read',
  'team:write',
  'settings:write',
  'ai:chat',
]);

export async function initDatabase(): Promise<void> {
  validateRuntimeEnv();
  const health = await checkDatabaseHealth();
  if (!health.ok) {
    throw new Error(`Unable to connect to Neon PostgreSQL: ${health.error}`);
  }
  if (!health.hasVector) {
    console.warn('Warning: pgvector extension is not installed. Run "npm run db:migrate" before using vector search.');
  }
}

export async function seedDefaultRolesForInstitution(
  institutionId: string,
  client?: pg.PoolClient
): Promise<void> {
  const defaultRoles = [
    {
      name: 'Institution Admin',
      description: 'Full institutional access. Manage users, settings, data & billing.',
      permissions: [
        'overview:read',
        'inquiries:write',
        'students:write',
        'knowledge:write',
        'analytics:read',
        'automations:write',
        'team:write',
        'settings:write',
        'ai:chat',
      ],
    },
    {
      name: 'Admissions Manager',
      description: 'Manage inquiries, student records, and automated workflows.',
      permissions: [
        'overview:read',
        'inquiries:write',
        'students:write',
        'knowledge:read',
        'analytics:read',
        'automations:write',
        'team:read',
        'ai:chat',
      ],
    },
    {
      name: 'Faculty',
      description: 'Access assigned academic info, knowledge base, and student records.',
      permissions: [
        'overview:read',
        'inquiries:read',
        'students:read',
        'knowledge:write',
        'analytics:read',
        'ai:chat',
      ],
    },
    {
      name: 'Support Agent',
      description: 'Respond to inquiries and use the AI Assistant.',
      permissions: ['overview:read', 'inquiries:write', 'students:read', 'knowledge:read', 'ai:chat'],
    },
    {
      name: 'Viewer',
      description: 'Read-only access to institution overview and analytics.',
      permissions: ['overview:read', 'inquiries:read', 'students:read', 'knowledge:read', 'analytics:read'],
    },
  ];

  const insertRoles = async (execClient: pg.PoolClient) => {
    for (const r of defaultRoles) {
      await execClient.query(
        `
          INSERT INTO roles (id, institution_id, name, description, permissions)
          VALUES ($1, $2, $3, $4, $5::jsonb)
          ON CONFLICT (institution_id, name) DO NOTHING
        `,
        [crypto.randomUUID(), institutionId, r.name, r.description, JSON.stringify(r.permissions)]
      );
    }
  };

  if (client) {
    await insertRoles(client);
  } else {
    await withTransaction(insertRoles, { institutionId });
  }
}
