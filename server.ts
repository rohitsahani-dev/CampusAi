import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import { checkDatabaseHealth, closePool, initDatabase, isDatabaseConfigured, query } from './server/db.ts';
import { getPoolStats } from './server/pg.ts';
import { getAiRuntimeStats } from './server/ai.ts';
import { runMigrations } from './server/migrate.ts';
import { migrateSqliteToPostgres } from './server/scripts/migrateFromSqlite.ts';
import { verifyCsrfOrigin } from './server/auth.ts';
import authAndInstitutionsRouter from './server/routes/authAndInstitutions.ts';
import crmAndAnalyticsRouter from './server/routes/crmAndAnalytics.ts';
import knowledgeAiAutomationsTeamRouter from './server/routes/knowledgeAiAutomationsTeam.ts';

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  let dbReady = false;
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
      dbReady = true;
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

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Bounded in-memory rate limiter for API routes with periodic eviction
  const rateHits = new Map<string, { count: number; resetAt: number }>();
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of rateHits.entries()) {
      if (v.resetAt < now) rateHits.delete(k);
    }
  }, 60_000);
  cleanupTimer.unref();

  app.use('/api', (req, res, next) => {
    const key = req.ip || 'local';
    const now = Date.now();
    const entry = rateHits.get(key);
    if (!entry || entry.resetAt < now) {
      rateHits.set(key, { count: 1, resetAt: now + 60_000 });
    } else {
      entry.count += 1;
      if (entry.count > 300) {
        return res.status(429).json({ error: 'Rate limit exceeded. Please slow down.' });
      }
    }
    return next();
  });

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  app.get('/widget-embed.js', (req, res) => {
    const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
    const host = req.get('x-forwarded-host') || req.get('host') || `localhost:${PORT}`;
    const originJson = JSON.stringify(`${proto}://${host}`);
    const script = `(function(){
  if (window.__campusAiWidgetLoaded) return;
  window.__campusAiWidgetLoaded = true;
  var current = document.currentScript || document.querySelector('script[data-institution]');
  if (!current) return;
  var slug = String(current.getAttribute('data-institution') || '').trim().toLowerCase();
  if (!/^[a-z0-9-]+$/.test(slug)) return;
  var pos = current.getAttribute('data-position') === 'bottom-left' ? 'left' : 'right';
  var base = ${originJson};
  try {
    if (current.src) base = new URL(current.src, window.location.href).origin;
  } catch (e) {}
  var open = false;
  var btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute('aria-label', 'Open Campus AI Assistant');
  btn.style.cssText = 'position:fixed;bottom:20px;' + pos + ':20px;z-index:2147483646;width:56px;height:56px;border-radius:16px;border:1px solid #2A2C29;background:#171817;color:#B7F357;box-shadow:0 12px 32px rgba(0,0,0,0.22);cursor:pointer;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;transition:transform 0.15s ease;';
  var iconOpen = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
  var iconClose = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
  btn.innerHTML = iconOpen;
  var frame = document.createElement('iframe');
  frame.title = 'Campus AI Student Assistant';
  frame.src = base + '/?widget=' + encodeURIComponent(slug);
  frame.setAttribute('allow', 'clipboard-write');
  frame.style.cssText = 'position:fixed;bottom:88px;' + pos + ':20px;z-index:2147483645;width:min(390px,calc(100vw - 24px));height:min(620px,calc(100vh - 110px));border:1px solid #E9EAE6;border-radius:16px;background:#FFFFFF;box-shadow:0 20px 60px rgba(0,0,0,0.2);display:none;';
  btn.addEventListener('click', function(){
    open = !open;
    frame.style.display = open ? 'block' : 'none';
    btn.innerHTML = open ? iconClose : iconOpen;
    btn.setAttribute('aria-label', open ? 'Close Campus AI Assistant' : 'Open Campus AI Assistant');
  });
  window.addEventListener('keydown', function(ev){
    if (ev.key === 'Escape' && open) {
      open = false;
      frame.style.display = 'none';
      btn.innerHTML = iconOpen;
      btn.setAttribute('aria-label', 'Open Campus AI Assistant');
    }
  });
  document.body.appendChild(frame);
  document.body.appendChild(btn);
})();`;
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.send(script);
  });

  app.get('/api/health', async (_req, res) => {
    const demoLoginEnabled = process.env.ALLOW_DEMO_LOGIN === 'true' || process.env.NODE_ENV !== 'production';
    if (!isDatabaseConfigured()) {
      return res.status(503).json({
        ok: false,
        service: 'campus-ai',
        database: 'not_configured',
        missingEnv: [
          'DATABASE_URL',
          ...(!process.env.DATABASE_URL_UNPOOLED?.trim() ? ['DATABASE_URL_UNPOOLED'] : []),
          ...(process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET?.trim() ? ['SESSION_SECRET'] : []),
        ],
        pgvector: false,
        demoLoginEnabled,
        timestamp: new Date().toISOString(),
      });
    }
    const dbHealth = await checkDatabaseHealth();
    dbReady = dbHealth.ok;
    let migrationsApplied: string[] = [];
    if (dbHealth.ok) {
      try {
        const mRes = await query<{ version: string }>('SELECT version FROM schema_migrations ORDER BY version ASC');
        migrationsApplied = mRes.rows.map((r) => r.version);
      } catch {
        migrationsApplied = [];
      }
    }
    const status = dbHealth.ok ? 200 : 503;
    return res.status(status).json({
      ok: dbHealth.ok,
      service: 'campus-ai',
      database: dbHealth.ok ? 'postgresql' : 'unavailable',
      pgvector: Boolean(dbHealth.hasVector),
      migrationsApplied,
      demoLoginEnabled,
      configStatus: {
        hasDatabaseUrl: Boolean(process.env.DATABASE_URL?.trim()),
        hasDatabaseUrlUnpooled: Boolean(process.env.DATABASE_URL_UNPOOLED?.trim()),
        hasSessionSecret: Boolean(process.env.SESSION_SECRET?.trim() && process.env.SESSION_SECRET.trim().length >= 32),
        hasGeminiKey: Boolean(process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
        allowDemoLogin: process.env.ALLOW_DEMO_LOGIN || 'unset',
      },
      dbLatencyMs: dbHealth.latencyMs,
      pool: getPoolStats(),
      aiRuntime: getAiRuntimeStats(),
      timestamp: new Date().toISOString(),
    });
  });

  // Short-circuit API data routes cleanly when PostgreSQL is not configured (no silent SQLite fallback)
  app.use('/api', (req, res, next) => {
    if (!isDatabaseConfigured()) {
      return res.status(503).json({
        error: 'Neon PostgreSQL is not configured yet. Add DATABASE_URL in Settings > Secrets and run npm run db:migrate.',
        code: 'DB_NOT_CONFIGURED',
      });
    }
    void dbReady;
    return next();
  });

  app.use('/api', verifyCsrfOrigin);
  app.use('/api', authAndInstitutionsRouter);
  app.use('/api', crmAndAnalyticsRouter);
  app.use('/api', knowledgeAiAutomationsTeamRouter);

  // Explicit JSON 404 handler for unknown API routes (never fall through to SPA HTML)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // API / Multer error handler
  app.use('/api', (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = err instanceof Error ? err.message : 'Unexpected server error.';
    const status = typeof (err as { status?: number })?.status === 'number'
      ? (err as { status: number }).status
      : typeof (err as { statusCode?: number })?.statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
        : 500;
    if (status >= 500) {
      console.error('API Error:', message);
    }
    return res.status(status).json({ error: status >= 500 ? 'Internal server error.' : message });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build artifacts not found.');
      }
    });
  } else {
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
    clearInterval(cleanupTimer);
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
