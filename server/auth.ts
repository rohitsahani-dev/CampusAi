import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { query, withClient } from './db.ts';

const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim() || '';
  if (configured.length >= 16) {
    return configured;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET must be set to a persistent secret (32+ chars) in production.');
  }
  return EPHEMERAL_DEV_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function hashOpaqueToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export interface SessionPayload {
  sessionId?: string;
  userId: string;
  email: string;
  fullName: string;
  activeInstitutionId: string;
  exp: number;
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>, ttlSeconds = 7 * 24 * 3600): string {
  const fullPayload: SessionPayload = {
    ...payload,
    sessionId: payload.sessionId || `sess_${crypto.randomUUID()}`,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function createPersistedSession(params: {
  userId: string;
  email: string;
  fullName: string;
  activeInstitutionId: string;
  ttlSeconds?: number;
}): Promise<{ sessionId: string; token: string }> {
  const ttlSeconds = params.ttlSeconds ?? 7 * 24 * 3600;
  const sessionId = `sess_${crypto.randomUUID()}`;
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

  await query(
    `INSERT INTO sessions (id, user_id, active_institution_id, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [sessionId, params.userId, params.activeInstitutionId, expiresAt]
  );

  const token = signSessionToken(
    {
      sessionId,
      userId: params.userId,
      email: params.email,
      fullName: params.fullName,
      activeInstitutionId: params.activeInstitutionId,
    },
    ttlSeconds
  );
  return { sessionId, token };
}

export async function isSessionActive(sessionId: string | undefined, userId: string): Promise<boolean> {
  if (!sessionId) return false;
  const res = await query<{ id: string }>(
    `SELECT id FROM sessions
     WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > NOW()`,
    [sessionId, userId]
  );
  return (res.rowCount || 0) > 0;
}

interface CachedAuthEntry {
  ctx: AuthContext;
  expiresAt: number;
}

const AUTH_CACHE_TTL_MS = 20_000;
const AUTH_CACHE_MAX_SIZE = 500;
const authContextCache = new Map<string, CachedAuthEntry>();

function pruneAuthCache(now: number) {
  if (authContextCache.size <= AUTH_CACHE_MAX_SIZE) return;
  for (const [k, v] of authContextCache.entries()) {
    if (v.expiresAt <= now) authContextCache.delete(k);
  }
  if (authContextCache.size > AUTH_CACHE_MAX_SIZE) {
    const oldestKey = authContextCache.keys().next().value;
    if (oldestKey) authContextCache.delete(oldestKey);
  }
}

export function invalidateAuthCache(filter?: {
  sessionId?: string;
  userId?: string;
  institutionId?: string;
}): void {
  if (!filter) {
    authContextCache.clear();
    return;
  }
  for (const [key, entry] of authContextCache.entries()) {
    const matchSession = filter.sessionId && entry.ctx.sessionId === filter.sessionId;
    const matchUser = filter.userId && entry.ctx.userId === filter.userId;
    const matchInst = filter.institutionId && entry.ctx.institutionId === filter.institutionId;
    if (matchSession || matchUser || matchInst) {
      authContextCache.delete(key);
    }
  }
}

export async function revokeSession(sessionId: string | undefined): Promise<void> {
  if (!sessionId) return;
  invalidateAuthCache({ sessionId });
  await query(
    `UPDATE sessions SET revoked_at = NOW() WHERE id = $1 AND revoked_at IS NULL`,
    [sessionId]
  );
}

export async function revokeAllUserSessions(userId: string): Promise<void> {
  invalidateAuthCache({ userId });
  await query(
    `UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId]
  );
}

export async function updateSessionInstitution(sessionId: string | undefined, institutionId: string): Promise<void> {
  if (!sessionId) return;
  invalidateAuthCache({ sessionId });
  await query(
    `UPDATE sessions SET active_institution_id = $1 WHERE id = $2 AND revoked_at IS NULL`,
    [institutionId, sessionId]
  );
}

export function sanitizePermissionsForDemo(permissions: string[], isDemo: boolean): string[] {
  if (!isDemo) return permissions;
  return permissions.filter((p) => {
    const normalized = p.trim().toLowerCase();
    return normalized !== '*' && !normalized.startsWith('superadmin');
  });
}

export function hasRolePermission(permissions: string[], requiredPermission: string): boolean {
  if (permissions.includes('*')) return true;
  if (permissions.includes(requiredPermission)) return true;
  const [resource, action] = requiredPermission.split(':');
  // Write permission implies read permission on the same resource
  if (action === 'read' && permissions.includes(`${resource}:write`)) {
    return true;
  }
  return false;
}

export interface AuthContext {
  sessionId: string;
  userId: string;
  email: string;
  fullName: string;
  institutionId: string;
  roleName: string;
  permissions: string[];
  isDemo: boolean;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > -1) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      result[k] = v;
    }
  }
  return result;
}

export function extractTokenFromRequest(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies['campus_ai_session'] || null;
}

export function isCookieAuthenticated(req: Request): boolean {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) return false;
  const cookies = parseCookies(req.headers.cookie);
  return Boolean(cookies['campus_ai_session']);
}

export function setSessionCookie(res: Response, token: string, isSecure: boolean) {
  const parts = [
    `campus_ai_session=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'Max-Age=604800',
  ];
  if (isSecure) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res: Response, isSecure: boolean) {
  const parts = [
    'campus_ai_session=',
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isSecure) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function isSecureRequest(req: Request): boolean {
  return req.secure || req.headers['x-forwarded-proto'] === 'https';
}

export function verifyCsrfOrigin(req: Request, res: Response, next: NextFunction) {
  const method = req.method.toUpperCase();
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    return next();
  }
  // Public widget endpoints and Bearer-token API calls are exempt from cookie CSRF check
  if (req.path.startsWith('/public/widget/') && !req.path.endsWith('/verify')) {
    return next();
  }
  if (!isCookieAuthenticated(req)) {
    return next();
  }

  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  const referer = typeof req.headers.referer === 'string' ? req.headers.referer : '';
  const sourceHeader = origin || referer;
  if (!sourceHeader) {
    return next();
  }

  try {
    const sourceHost = new URL(sourceHeader).host.toLowerCase();
    const expectedHosts = new Set<string>();
    const reqHost = typeof req.headers.host === 'string' ? req.headers.host.toLowerCase() : '';
    const forwardedHost = typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim().toLowerCase()
      : '';
    if (reqHost) expectedHosts.add(reqHost);
    if (forwardedHost) expectedHosts.add(forwardedHost);
    if (process.env.APP_URL) {
      try {
        expectedHosts.add(new URL(process.env.APP_URL).host.toLowerCase());
      } catch {
        // ignore invalid APP_URL
      }
    }

    if (expectedHosts.size > 0 && !expectedHosts.has(sourceHost)) {
      return res.status(403).json({ error: 'Cross-origin state-changing request rejected.' });
    }
  } catch {
    return res.status(403).json({ error: 'Invalid Origin header.' });
  }

  return next();
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const token = extractTokenFromRequest(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const session = verifySessionToken(token);
    if (!session || !session.sessionId) {
      return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    }

    const requestedInstHeader = typeof req.headers['x-institution-id'] === 'string' ? req.headers['x-institution-id'].trim() : '';
    const targetInstId = requestedInstHeader || session.activeInstitutionId;
    const cacheKey = `${session.sessionId}:${targetInstId}`;
    const now = Date.now();
    const cached = authContextCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      req.auth = cached.ctx;
      return next();
    }
    if (cached) {
      authContextCache.delete(cacheKey);
    }

    // Single round-trip check enforcing session revocation, active tenant membership, and role permissions under RLS context
    const row = await withClient(
      async (client) => {
        const resAuth = await client.query<{
          session_active: boolean;
          institution_id: string | null;
          role_name: string | null;
          email: string | null;
          full_name: string | null;
          user_is_demo: boolean | null;
          inst_is_demo: boolean | null;
          permissions: unknown;
        }>(
          `SELECT
             (s.id IS NOT NULL) AS session_active,
             m.institution_id,
             m.role_name,
             u.email,
             u.full_name,
             u.is_demo AS user_is_demo,
             i.is_demo AS inst_is_demo,
             r.permissions
           FROM (SELECT $1::text AS sid, $2::text AS uid, $3::text AS iid) p
           LEFT JOIN sessions s
             ON s.id = p.sid AND s.user_id = p.uid AND s.revoked_at IS NULL AND s.expires_at > NOW()
           LEFT JOIN memberships m
             ON m.user_id = p.uid AND m.institution_id = p.iid AND m.status = 'Active'
           LEFT JOIN users u
             ON u.id = m.user_id
           LEFT JOIN institutions i
             ON i.id = m.institution_id
           LEFT JOIN roles r
             ON r.institution_id = m.institution_id AND r.name = m.role_name`,
          [session.sessionId!, session.userId, targetInstId]
        );
        return resAuth.rows[0] || null;
      },
      { userId: session.userId, institutionId: targetInstId }
    );

    if (!row || !row.session_active) {
      return res.status(401).json({ error: 'Session has been revoked or expired. Please sign in again.' });
    }
    if (!row.institution_id || !row.role_name || !row.email || !row.full_name) {
      return res.status(403).json({ error: 'Access denied: you do not have active membership in this institution.' });
    }

    const isDemo = Boolean(row.user_is_demo);
    // Defense-in-depth: demo accounts may never access real (non-demo) institutions
    if (isDemo && !row.inst_is_demo) {
      return res.status(403).json({ error: 'Demo accounts can only access demo institutions.' });
    }

    let permissions: string[] = [];
    if (Array.isArray(row.permissions)) {
      permissions = row.permissions.map((p) => String(p));
    } else if (typeof row.permissions === 'string') {
      try {
        permissions = JSON.parse(row.permissions);
      } catch {
        permissions = [];
      }
    }
    permissions = sanitizePermissionsForDemo(permissions, isDemo);

    const ctx: AuthContext = {
      sessionId: session.sessionId,
      userId: session.userId,
      email: row.email,
      fullName: row.full_name,
      institutionId: row.institution_id,
      roleName: row.role_name,
      permissions,
      isDemo,
    };

    pruneAuthCache(now);
    authContextCache.set(cacheKey, { ctx, expiresAt: now + AUTH_CACHE_TTL_MS });
    req.auth = ctx;
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requirePermission(permission: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!hasRolePermission(req.auth.permissions, permission)) {
      return res.status(403).json({
        error: `Insufficient permissions (${permission} required for role ${req.auth.roleName}).`,
      });
    }
    return next();
  };
}
