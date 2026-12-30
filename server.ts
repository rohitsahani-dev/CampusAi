import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createExpressApp } from './server/app.ts';
import { closePool, initDatabase, isDatabaseConfigured } from './server/db.ts';
import { runMigrations } from './server/migrate.ts';
import { migrateSqliteToPostgres } from './server/scripts/migrateFromSqlite.ts';

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  if (isDatabaseConfigured()) {
    try {
      await initDatabase();
      let ranMigrations = false;
      if (process.env.AUTO_RUN_MIGRATIONS !== 'false') {
        const migRes = await runMigrations();
        ranMigrations = migRes.applied.length > 0 || migRes.skipped.length > 0;
      }
      const canRunSeed = Boolean(process.env.DATABASE_URL_UNPOOLED?.trim()) || ranMigrations;
      if (canRunSeed && (process.env.ALLOW_DEMO_LOGIN === 'true' || process.env.NODE_ENV !== 'production')) {
        const importRes = await migrateSqliteToPostgres({ onlyIfEmpty: true });
        if (!importRes.skipped) {
          console.log('Imported initial dataset from SQLite backup snapshot into Neon PostgreSQL.');
        }
      }
    } catch (err) {
      console.error(
        'PostgreSQL initialization warning (server will listen in degraded mode until DB is reachable):',
        err instanceof Error ? err.message : err
      );
    }
  } else {
    console.warn(
      'DATABASE_URL is not set. Starting server in unconfigured mode: configure DATABASE_URL in Settings > Secrets, then run "npm run db:migrate" and restart.'
    );
  }

  const { app, cleanup } = createExpressApp();

  if (process.env.NODE_ENV === 'production') {
    const serverDir = path.dirname(fileURLToPath(import.meta.url));
    const distDir = path.resolve(serverDir, 'dist');
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (normalized.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (normalized.includes('/assets/') && !normalized.includes('/aistudio/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (normalized.includes('/src/assets/images/')) {
            res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=86400');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      if (req.path === '/api' || req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'API endpoint not found.' });
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.setHeader('Cache-Control', 'no-cache');
        return res.sendFile(indexFile);
      }
      return res.status(404).send('Build artifacts not found.');
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`CAMPUS AI server running on http://localhost:${PORT}`);
  });

  const shutdown = async (signal: string) => {
    console.log(`${signal} received, shutting down gracefully...`);
    cleanup();
    server.close(async () => {
      await closePool().catch((err) => console.error('Error closing PG pool:', err));
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('Failed to start CAMPUS AI server:', err instanceof Error ? err.message : err);
  process.exit(1);
});
