import pg from 'pg';

const { Pool } = pg;

export type QueryParam = string | number | boolean | null | Date | Buffer | Record<string, unknown> | unknown[];

export interface TransactionOptions {
  institutionId?: string;
  userId?: string;
}

let poolInstance: pg.Pool | null = null;

function isLocalHost(connectionString: string): boolean {
  try {
    const parsed = new URL(connectionString);
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

export function resolveSslConfig(connectionString: string): pg.PoolConfig['ssl'] {
  const requiresSsl =
    connectionString.includes('sslmode=require') ||
    connectionString.includes('sslmode=verify-full') ||
    connectionString.includes('sslmode=verify-ca') ||
    !isLocalHost(connectionString);

  if (!requiresSsl) return false;
  return { rejectUnauthorized: true };
}

export function getRequiredDatabaseUrl(preferUnpooled = false): string {
  const raw = preferUnpooled
    ? process.env.DATABASE_URL_UNPOOLED?.trim() || process.env.DATABASE_URL?.trim()
    : process.env.DATABASE_URL?.trim();

  if (!raw) {
    const needed = preferUnpooled ? 'DATABASE_URL_UNPOOLED (or DATABASE_URL)' : 'DATABASE_URL';
    throw new Error(
      `Missing required PostgreSQL environment variable: ${needed}. Configure it in Settings > Secrets (or your deployment environment).`
    );
  }
  return raw;
}

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

export function validateRuntimeEnv(): void {
  getRequiredDatabaseUrl(false);

  if (process.env.NODE_ENV === 'production') {
    const secret = process.env.SESSION_SECRET?.trim() || '';
    if (secret.length < 32) {
      throw new Error(
        'Missing or weak SESSION_SECRET in production. Set a cryptographically random secret of at least 32 characters.'
      );
    }
  }
}

function resolvePoolMax(): number {
  const configured = Number(process.env.PG_POOL_MAX);
  if (Number.isFinite(configured) && configured > 0) return configured;
  return process.env.VERCEL ? 5 : 20;
}

export function getPool(): pg.Pool {
  if (!poolInstance) {
    const connectionString = getRequiredDatabaseUrl(false);
    const isServerless = Boolean(process.env.VERCEL);
    poolInstance = new Pool({
      connectionString,
      ssl: resolveSslConfig(connectionString),
      max: resolvePoolMax(),
      idleTimeoutMillis: isServerless ? 10_000 : 30_000,
      connectionTimeoutMillis: 8_000,
      statement_timeout: 15_000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
    });

    poolInstance.on('error', (err) => {
      console.error('Unexpected PostgreSQL pool error:', err.message);
    });
  }
  return poolInstance;
}

export function getPoolStats() {
  const max = resolvePoolMax();
  if (!poolInstance) {
    return { totalCount: 0, idleCount: 0, waitingCount: 0, max };
  }
  return {
    totalCount: poolInstance.totalCount,
    idleCount: poolInstance.idleCount,
    waitingCount: poolInstance.waitingCount,
    max,
  };
}

async function applyLocalContext(client: pg.PoolClient, options?: TransactionOptions): Promise<void> {
  const hasInst = Boolean(options?.institutionId);
  const hasUser = Boolean(options?.userId);
  if (hasInst && hasUser) {
    await client.query(
      "SELECT set_config('app.current_institution_id', $1, true), set_config('app.current_user_id', $2, true)",
      [options!.institutionId!, options!.userId!]
    );
  } else if (hasInst) {
    await client.query("SELECT set_config('app.current_institution_id', $1, true)", [
      options!.institutionId!,
    ]);
  } else if (hasUser) {
    await client.query("SELECT set_config('app.current_user_id', $1, true)", [
      options!.userId!,
    ]);
  }
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: QueryParam[] = []
): Promise<pg.QueryResult<T>> {
  return getPool().query<T>(text, params);
}

export async function withClient<T>(
  fn: (client: pg.PoolClient) => Promise<T>,
  options?: TransactionOptions
): Promise<T> {
  const client = await getPool().connect();
  const needsTx = Boolean(options?.institutionId || options?.userId);
  try {
    if (needsTx) {
      await client.query('BEGIN');
      await applyLocalContext(client, options);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    }
    return await fn(client);
  } catch (err) {
    if (needsTx) {
      await client.query('ROLLBACK').catch(() => undefined);
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function withTransaction<T>(
  fn: (client: pg.PoolClient) => Promise<T>,
  options?: TransactionOptions
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await applyLocalContext(client, options);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function checkDatabaseHealth(): Promise<{
  ok: boolean;
  latencyMs: number;
  pgVersion?: string;
  hasVector?: boolean;
  isCampusAppRole?: boolean;
  isRestrictedRole?: boolean;
  rlsEnforced?: boolean;
  error?: string;
}> {
  const startedAt = Date.now();
  try {
    const res = await query<{
      version: string;
      has_vector: boolean;
      is_campus_app: boolean;
      is_restricted_role: boolean;
    }>(`
      SELECT
        version() AS version,
        EXISTS(SELECT 1 FROM pg_extension WHERE extname = 'vector') AS has_vector,
        (current_user = 'campus_app') AS is_campus_app,
        COALESCE(
          (SELECT (NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcreatedb AND NOT r.rolcreaterole)
           FROM pg_roles r WHERE r.rolname = current_user),
          false
        ) AS is_restricted_role
    `);
    const row = res.rows[0];
    const isRestricted = Boolean(row?.is_restricted_role);
    return {
      ok: true,
      latencyMs: Date.now() - startedAt,
      pgVersion: row?.version?.split(' ').slice(0, 2).join(' '),
      hasVector: Boolean(row?.has_vector),
      isCampusAppRole: Boolean(row?.is_campus_app),
      isRestrictedRole: isRestricted,
      rlsEnforced: isRestricted,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      error: err instanceof Error ? err.message : 'Database health check failed.',
    };
  }
}

export async function closePool(): Promise<void> {
  if (poolInstance) {
    const current = poolInstance;
    poolInstance = null;
    await current.end();
  }
}

export function boolToInt(val: unknown): number {
  if (val === true || val === 1 || val === '1' || val === 'true') return 1;
  return 0;
}

export function boolOrNullToInt(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  return boolToInt(val);
}

export function toIsoString(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string') return val;
  return '';
}

export function toJsonString(val: unknown, fallback = '[]'): string {
  if (typeof val === 'string') return val;
  if (val === null || val === undefined) return fallback;
  return JSON.stringify(val);
}

export function toNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function serializeInstitution(row: Record<string, unknown> | undefined | null) {
  if (!row) return null;
  return {
    ...row,
    grounding_strictness: toNumber(row.grounding_strictness, 0.1),
    require_grounding: boolToInt(row.require_grounding),
    enable_citations: boolToInt(row.enable_citations),
    human_escalation: boolToInt(row.human_escalation),
    two_factor_enforced: boolToInt(row.two_factor_enforced),
    ip_restriction_enabled: boolToInt(row.ip_restriction_enabled),
    is_demo: boolToInt(row.is_demo),
    session_timeout_days: toNumber(row.session_timeout_days, 7),
    monthly_query_limit: toNumber(row.monthly_query_limit, 5000),
    storage_limit_bytes: toNumber(row.storage_limit_bytes, 10_737_418_240),
    allowed_domains: toJsonString(row.allowed_domains, '["localhost"]'),
    widget_suggested_questions: toJsonString(row.widget_suggested_questions, '[]'),
    created_at: toIsoString(row.created_at),
    updated_at: toIsoString(row.updated_at),
  };
}

export function serializeRecordWithDemo<T extends Record<string, unknown>>(row: T): T {
  const out: Record<string, unknown> = { ...row };
  if ('is_demo' in out) out.is_demo = boolToInt(out.is_demo);
  if ('file_size_bytes' in out) out.file_size_bytes = toNumber(out.file_size_bytes, 0);
  if ('escalated' in out) out.escalated = boolToInt(out.escalated);
  if ('is_read' in out) out.is_read = boolToInt(out.is_read);
  if ('helpful' in out) out.helpful = boolOrNullToInt(out.helpful);
  if ('relevance_score' in out) out.relevance_score = toNumber(out.relevance_score, 0);
  if ('estimated_cost_usd' in out) out.estimated_cost_usd = toNumber(out.estimated_cost_usd, 0);
  if ('created_at' in out && out.created_at) out.created_at = toIsoString(out.created_at);
  if ('updated_at' in out && out.updated_at) out.updated_at = toIsoString(out.updated_at);
  if ('last_active_at' in out && out.last_active_at) out.last_active_at = toIsoString(out.last_active_at);
  if ('last_run_at' in out && out.last_run_at) out.last_run_at = toIsoString(out.last_run_at);
  if ('executed_at' in out && out.executed_at) out.executed_at = toIsoString(out.executed_at);
  return out as T;
}

export function formatPgVector(values: number[]): string {
  return `[${values.map((v) => (Number.isFinite(v) ? v : 0)).join(',')}]`;
}
