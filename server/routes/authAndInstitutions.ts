import crypto from 'node:crypto';
import multer from 'multer';
import { put as blobPut, del as blobDel } from '@vercel/blob';
import { Router, type Request, type Response, type NextFunction } from 'express';
import {
  query,
  withClient,
  withTransaction,
  seedDefaultRolesForInstitution,
  serializeInstitution,
} from '../db.ts';
import {
  hashPassword,
  verifyPassword,
  hashOpaqueToken,
  timingSafeEqualStrings,
  createPersistedSession,
  isSessionActive,
  revokeSession,
  revokeAllUserSessions,
  updateSessionInstitution,
  signSessionToken,
  setSessionCookie,
  clearSessionCookie,
  isSecureRequest,
  requireAuth,
  extractTokenFromRequest,
  verifySessionToken,
  sanitizePermissionsForDemo,
} from '../auth.ts';
import { invalidateInstitutionAiCache } from '../ai.ts';
import {
  MAX_IMAGE_BYTES,
  validateImageUpload,
  buildSafeMediaPath,
  validateExternalImageUrl,
  isBlobStorageConfigured,
  isVercelBlobUrl,
} from '../media.ts';

const router = Router();

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
});

const ALLOWED_DEFAULT_ROUTES = new Set([
  'overview',
  'ai-assistant',
  'inquiries',
  'students',
  'knowledge',
  'analytics',
  'automations',
  'team',
  'settings',
  'widget-studio',
]);

function sanitizeUserPreferences(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const src = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (typeof src.defaultRoute === 'string' && ALLOWED_DEFAULT_ROUTES.has(src.defaultRoute)) {
    out.defaultRoute = src.defaultRoute;
  }
  if (typeof src.sidebarCollapsed === 'boolean') {
    out.sidebarCollapsed = src.sidebarCollapsed;
  }
  if (typeof src.timezone === 'string' && src.timezone.trim().length >= 2 && src.timezone.length <= 64) {
    out.timezone = src.timezone.trim();
  }
  if (typeof src.dateFormat === 'string' && ['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY'].includes(src.dateFormat)) {
    out.dateFormat = src.dateFormat;
  }
  if (typeof src.language === 'string' && ['en', 'en-ne', 'ne'].includes(src.language)) {
    out.language = src.language;
  }
  if (src.notifications && typeof src.notifications === 'object' && !Array.isArray(src.notifications)) {
    const n = src.notifications as Record<string, unknown>;
    const cleanN: Record<string, boolean> = {};
    for (const k of ['email', 'inApp', 'announcements', 'assignments', 'aiSystem']) {
      if (typeof n[k] === 'boolean') cleanN[k] = n[k];
    }
    if (Object.keys(cleanN).length > 0) out.notifications = cleanN;
  }
  return out;
}

function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50) || `inst-${Date.now()}`
  );
}

function parseJsonArray(val: unknown): string[] {
  if (Array.isArray(val)) return val.map((v) => String(v));
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed.map((v) => String(v)) : [];
    } catch {
      return [];
    }
  }
  return [];
}

async function getUserAuthBundle(userId: string, activeInstitutionId: string) {
  const row = await withClient(
    async (client) => {
      const res = await client.query<{
        id: string;
        email: string;
        full_name: string;
        phone?: string;
        avatar_url: string;
        theme_preference?: string;
        theme_onboarding_completed?: boolean;
        preferences?: unknown;
        is_demo: boolean;
        memberships: Array<{
          institution_id: string;
          role_name: string;
          department: string;
          status: string;
          institution_name: string;
          institution_slug: string;
          institution_type: string;
          institution_logo_url: string;
        }>;
      }>(
        `SELECT
           u.id, u.email, u.full_name, u.phone, u.avatar_url, u.theme_preference,
           u.theme_onboarding_completed, u.preferences, u.is_demo,
           COALESCE(
             (SELECT json_agg(m_row ORDER BY m_row.inst_created_at ASC)
              FROM (
                SELECT m.institution_id, m.role_name, m.department, m.status,
                       i.name AS institution_name, i.slug AS institution_slug,
                       i.type AS institution_type, COALESCE(i.logo_url, '') AS institution_logo_url,
                       i.created_at AS inst_created_at
                FROM memberships m
                JOIN institutions i ON i.id = m.institution_id
                WHERE m.user_id = u.id AND m.status = 'Active'
                  AND (NOT u.is_demo OR i.is_demo = TRUE)
              ) m_row),
             '[]'::json
           ) AS memberships
         FROM users u
         WHERE u.id = $1`,
        [userId]
      );
      const user = res.rows[0];
      if (!user) return null;
      const memberships = Array.isArray(user.memberships) ? user.memberships : [];
      if (memberships.length === 0) return null;

      const activeMem = memberships.find((m) => m.institution_id === activeInstitutionId) || memberships[0];
      // Set institution context on same client and fetch institution + role permissions in one query
      await client.query("SELECT set_config('app.current_institution_id', $1, true)", [activeMem.institution_id]);
      const instRoleRes = await client.query<{
        institution: Record<string, unknown> | null;
        permissions: unknown;
      }>(
        `SELECT
           (SELECT to_jsonb(i) FROM institutions i WHERE i.id = $1) AS institution,
           (SELECT r.permissions FROM roles r WHERE r.institution_id = $1 AND r.name = $2 LIMIT 1) AS permissions`,
        [activeMem.institution_id, activeMem.role_name]
      );
      const ir = instRoleRes.rows[0];
      return {
        user,
        memberships: memberships.map(({ inst_created_at: _c, ...rest }: Record<string, unknown>) => rest),
        activeMem,
        institution: ir?.institution || null,
        rawPermissions: ir?.permissions,
      };
    },
    { userId }
  );

  if (!row) return null;
  const { user, memberships, activeMem, institution, rawPermissions } = row;
  const permissions = sanitizePermissionsForDemo(
    parseJsonArray(rawPermissions),
    Boolean(user.is_demo)
  );

  return {
    user: {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      phone: user.phone || '',
      avatarUrl: user.avatar_url || '',
      themePreference: user.theme_preference === 'light' ? 'light' : 'dark',
      themeOnboardingCompleted: Boolean(user.theme_onboarding_completed),
      preferences: sanitizeUserPreferences(user.preferences),
      isDemo: Boolean(user.is_demo),
    },
    activeInstitution: serializeInstitution(institution),
    memberships,
    roleName: activeMem.role_name,
    permissions,
  };
}

router.post(
  '/auth/signup',
  asyncHandler(async (req, res) => {
    const { fullName, email, password, institutionName, institutionType, inviteToken } = req.body || {};
    const cleanName = typeof fullName === 'string' ? fullName.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanInst = typeof institutionName === 'string' ? institutionName.trim() : '';
    const cleanInviteToken = typeof inviteToken === 'string' ? inviteToken.trim() : '';

    if (!cleanName || cleanName.length < 2) {
      return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid work or institutional email.' });
    }
    if (typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    }
    // Validate institution name upfront when not redeeming a cryptographic invite token
    if (!cleanInviteToken && (!cleanInst || cleanInst.length < 2)) {
      return res.status(400).json({ error: 'Institution name is required to create your workspace.' });
    }

    const existingUser = await query('SELECT id FROM users WHERE email = $1', [cleanEmail]);
    if ((existingUser.rowCount || 0) > 0) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const userId = `user_${crypto.randomUUID()}`;
    const passwordHash = hashPassword(password);

    let activeInstId: string;
    try {
      activeInstId = await withTransaction(async (client) => {
        await client.query(
          `INSERT INTO users (id, email, password_hash, full_name, is_demo)
           VALUES ($1, $2, $3, $4, FALSE)`,
          [userId, cleanEmail, passwordHash, cleanName]
        );

        if (cleanInviteToken) {
          const tokenHash = hashOpaqueToken(cleanInviteToken);
          const invRes = await client.query<{
            id: string;
            institution_id: string;
            membership_id: string | null;
            email: string;
            role_name: string;
            expires_at: Date;
            accepted_at: Date | null;
          }>(
            `SELECT id, institution_id, membership_id, email, role_name, expires_at, accepted_at
             FROM lookup_invitation_by_token_hash($1)`,
            [tokenHash]
          );

          const inv = invRes.rows[0];
          if (
            !inv ||
            inv.accepted_at ||
            new Date(inv.expires_at).getTime() < Date.now() ||
            !timingSafeEqualStrings(inv.email.toLowerCase(), cleanEmail)
          ) {
            const err = new Error('Invitation token is invalid, expired, or does not match this email.') as Error & { status: number };
            err.status = 400;
            throw err;
          }

          await client.query("SELECT set_config('app.current_institution_id', $1, true)", [inv.institution_id]);

          const claimRes = await client.query(
            'UPDATE invitations SET accepted_at = NOW() WHERE id = $1 AND institution_id = $2 AND accepted_at IS NULL RETURNING id',
            [inv.id, inv.institution_id]
          );
          if ((claimRes.rowCount || 0) === 0) {
            const err = new Error('Invitation token has already been used.') as Error & { status: number };
            err.status = 409;
            throw err;
          }

          if (inv.membership_id) {
            await client.query(
              `UPDATE memberships
               SET user_id = $1, full_name = $2, status = 'Active', last_active_at = NOW()
               WHERE id = $3 AND institution_id = $4`,
              [userId, cleanName, inv.membership_id, inv.institution_id]
            );
          } else {
            await client.query(
              `INSERT INTO memberships (id, institution_id, user_id, email, full_name, role_name, department, status)
               VALUES ($1, $2, $3, $4, $5, $6, 'Admissions', 'Active')
               ON CONFLICT (institution_id, email)
               DO UPDATE SET user_id = EXCLUDED.user_id, full_name = EXCLUDED.full_name, status = 'Active', last_active_at = NOW()`,
              [`mem_${crypto.randomUUID()}`, inv.institution_id, userId, cleanEmail, cleanName, inv.role_name]
            );
          }

          return inv.institution_id;
        }

        const instId = `inst_${crypto.randomUUID()}`;
        const baseSlug = slugify(cleanInst);
        const slugRes = await client.query('SELECT id FROM institutions WHERE slug = $1', [baseSlug]);
        const finalSlug = (slugRes.rowCount || 0) > 0
          ? `${baseSlug}-${crypto.randomInt(100, 999)}`
          : baseSlug;

        await client.query(
          `INSERT INTO institutions (
             id, name, slug, type, contact_email, welcome_message, is_demo
           ) VALUES ($1, $2, $3, $4, $5, $6, FALSE)`,
          [
            instId,
            cleanInst,
            finalSlug,
            typeof institutionType === 'string' && institutionType.trim()
              ? institutionType.trim()
              : 'College / Higher Education Institution',
            cleanEmail,
            `Hello! Welcome to ${cleanInst}. How can I help you today?`,
          ]
        );

        await client.query("SELECT set_config('app.current_institution_id', $1, true)", [instId]);

        await seedDefaultRolesForInstitution(instId, client);

        await client.query(
          `INSERT INTO memberships (id, institution_id, user_id, email, full_name, role_name, department, status)
           VALUES ($1, $2, $3, $4, $5, 'Institution Admin', 'Administration', 'Active')`,
          [`mem_${crypto.randomUUID()}`, instId, userId, cleanEmail, cleanName]
        );

        await client.query(
          `INSERT INTO notifications (id, institution_id, title, description, category)
           VALUES ($1, $2, $3, $4, 'system')`,
          [
            crypto.randomUUID(),
            instId,
            'Institution workspace created',
            `${cleanInst} is ready. Upload institutional documents to enable grounded AI responses.`,
          ]
        );

        return instId;
      });
    } catch (err) {
      if ((err as { code?: string })?.code === '23505') {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }
      throw err;
    }

    const { token } = await createPersistedSession({
      userId,
      email: cleanEmail,
      fullName: cleanName,
      activeInstitutionId: activeInstId,
    });
    setSessionCookie(res, token, isSecureRequest(req));
    const bundle = await getUserAuthBundle(userId, activeInstId);
    return res.status(201).json({ token, ...bundle });
  })
);

router.post(
  '/auth/signin',
  asyncHandler(async (req, res) => {
    const { email, password } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail || typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const userRes = await query<{
      id: string;
      email: string;
      full_name: string;
      password_hash: string;
      is_demo: boolean;
    }>(
      'SELECT id, email, full_name, password_hash, is_demo FROM users WHERE email = $1',
      [cleanEmail]
    );
    const user = userRes.rows[0];
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const memRes = await withClient(
      (client) =>
        client.query<{ institution_id: string }>(
          `SELECT institution_id FROM memberships WHERE user_id = $1 AND status = 'Active' ORDER BY created_at ASC LIMIT 1`,
          [user.id]
        ),
      { userId: user.id }
    );
    const firstMem = memRes.rows[0];
    if (!firstMem) {
      return res.status(403).json({ error: 'No active institution membership found for this account.' });
    }

    await withClient(
      (client) =>
        client.query(
          'UPDATE memberships SET last_active_at = NOW() WHERE user_id = $1 AND institution_id = $2',
          [user.id, firstMem.institution_id]
        ),
      { institutionId: firstMem.institution_id }
    );

    const { token } = await createPersistedSession({
      userId: user.id,
      email: user.email,
      fullName: user.full_name,
      activeInstitutionId: firstMem.institution_id,
    });
    setSessionCookie(res, token, isSecureRequest(req));
    const bundle = await getUserAuthBundle(user.id, firstMem.institution_id);
    return res.json({ token, ...bundle });
  })
);

router.post(
  '/auth/demo',
  asyncHandler(async (req, res) => {
    const demoAllowed =
      process.env.ALLOW_DEMO_LOGIN === 'true' || process.env.NODE_ENV !== 'production';
    if (!demoAllowed) {
      return res.status(403).json({ error: 'Demo workspace login is disabled in production.' });
    }

    const userRes = await query<{ id: string; email: string; full_name: string }>(
      `SELECT id, email, full_name FROM users WHERE id = 'user_rohit_demo' AND is_demo = TRUE`
    );
    const demoUser = userRes.rows[0];
    if (!demoUser) {
      return res.status(404).json({ error: 'Demo workspace is not initialized in this database.' });
    }

    const memRes = await withClient(
      (client) =>
        client.query<{ institution_id: string }>(
          `SELECT m.institution_id
           FROM memberships m
           JOIN institutions i ON i.id = m.institution_id
           WHERE m.user_id = $1 AND m.status = 'Active' AND i.is_demo = TRUE
           ORDER BY m.created_at ASC LIMIT 1`,
          [demoUser.id]
        ),
      { userId: demoUser.id }
    );
    const activeInstId = memRes.rows[0]?.institution_id;
    if (!activeInstId) {
      return res.status(404).json({ error: 'Demo workspace institution not found.' });
    }

    const { token } = await createPersistedSession({
      userId: demoUser.id,
      email: demoUser.email,
      fullName: demoUser.full_name,
      activeInstitutionId: activeInstId,
    });
    setSessionCookie(res, token, isSecureRequest(req));
    const bundle = await getUserAuthBundle(demoUser.id, activeInstId);
    return res.json({ token, ...bundle });
  })
);

router.post(
  '/auth/forgot-password',
  asyncHandler(async (req, res) => {
    const { email } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }

    const userRes = await query<{ id: string; is_demo: boolean }>(
      'SELECT id, is_demo FROM users WHERE email = $1',
      [cleanEmail]
    );
    const user = userRes.rows[0];
    if (user && !user.is_demo) {
      const rawToken = crypto.randomBytes(32).toString('base64url');
      const tokenHash = hashOpaqueToken(rawToken);
      const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();

      await withTransaction(async (client) => {
        await client.query('UPDATE password_resets SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [
          user.id,
        ]);
        await client.query(
          `INSERT INTO password_resets (id, user_id, token_hash, expires_at)
           VALUES ($1, $2, $3, $4)`,
          [crypto.randomUUID(), user.id, tokenHash, expiresAt]
        );
      });
      // In production, deliver rawToken via a configured transactional email service.
    }

    return res.json({
      ok: true,
      message: 'If an account matches that email, password reset instructions have been issued.',
    });
  })
);

router.post(
  '/auth/reset-password',
  asyncHandler(async (req, res) => {
    const { email, resetCode, newPassword } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail || typeof resetCode !== 'string' || typeof newPassword !== 'string' || newPassword.length < 8) {
      return res.status(400).json({ error: 'Valid email, reset token, and password (8+ chars) are required.' });
    }

    const candidateHash = hashOpaqueToken(resetCode.trim());
    const ok = await withTransaction(async (client) => {
      const resRow = await client.query<{
        id: string;
        user_id: string;
        token_hash: string;
        expires_at: Date;
        used_at: Date | null;
      }>(
        `SELECT pr.id, pr.user_id, pr.token_hash, pr.expires_at, pr.used_at
         FROM password_resets pr
         JOIN users u ON u.id = pr.user_id
         WHERE u.email = $1 AND pr.token_hash = $2 AND pr.used_at IS NULL
         LIMIT 1`,
        [cleanEmail, candidateHash]
      );
      const row = resRow.rows[0];
      if (!row || !timingSafeEqualStrings(row.token_hash, candidateHash)) return false;
      if (new Date(row.expires_at).getTime() < Date.now()) return false;

      await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [
        hashPassword(newPassword),
        row.user_id,
      ]);
      await client.query('UPDATE password_resets SET used_at = NOW() WHERE id = $1', [row.id]);
      await client.query('UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [
        row.user_id,
      ]);
      return true;
    });

    if (!ok) {
      return res.status(400).json({ error: 'Invalid or expired reset token.' });
    }

    return res.json({ ok: true, message: 'Password updated and previous sessions revoked. You can now sign in.' });
  })
);

router.post(
  '/auth/signout',
  asyncHandler(async (req, res) => {
    const token = extractTokenFromRequest(req);
    if (token) {
      const session = verifySessionToken(token);
      if (session?.sessionId) {
        await revokeSession(session.sessionId);
      }
    }
    clearSessionCookie(res, isSecureRequest(req));
    return res.json({ ok: true });
  })
);

router.get(
  '/auth/me',
  asyncHandler(async (req, res) => {
    const token = extractTokenFromRequest(req);
    if (!token) {
      return res.json({ authenticated: false });
    }
    const session = verifySessionToken(token);
    if (!session || !session.sessionId) {
      return res.json({ authenticated: false });
    }

    const active = await isSessionActive(session.sessionId, session.userId);
    if (!active) {
      return res.json({ authenticated: false });
    }

    const requestedInstHeader = typeof req.headers['x-institution-id'] === 'string'
      ? req.headers['x-institution-id'].trim()
      : '';
    const bundle = await getUserAuthBundle(session.userId, requestedInstHeader || session.activeInstitutionId);
    if (!bundle) {
      return res.json({ authenticated: false });
    }
    return res.json({ authenticated: true, token, ...bundle });
  })
);

router.post(
  '/institutions',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (req.auth!.isDemo) {
      return res.status(403).json({
        error: 'Demo accounts cannot create real institutions. Please sign up for a personal account.',
      });
    }
    const { name, type, website, contactEmail, address, availablePrograms } = req.body || {};
    const cleanName = typeof name === 'string' ? name.trim() : '';
    if (!cleanName || cleanName.length < 2) {
      return res.status(400).json({ error: 'Institution name is required.' });
    }

    const instId = await withTransaction(async (client) => {
      const newId = `inst_${crypto.randomUUID()}`;
      const baseSlug = slugify(cleanName);
      const slugRes = await client.query('SELECT id FROM institutions WHERE slug = $1', [baseSlug]);
      const finalSlug = (slugRes.rowCount || 0) > 0
        ? `${baseSlug}-${crypto.randomInt(100, 999)}`
        : baseSlug;

      await client.query(
        `INSERT INTO institutions (
           id, name, slug, type, website, contact_email, address, available_programs, welcome_message, is_demo
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, FALSE)`,
        [
          newId,
          cleanName,
          finalSlug,
          typeof type === 'string' && type.trim() ? type.trim() : 'College / Higher Education Institution',
          typeof website === 'string' ? website.trim() : '',
          typeof contactEmail === 'string' && contactEmail.trim() ? contactEmail.trim() : req.auth!.email,
          typeof address === 'string' ? address.trim() : '',
          typeof availablePrograms === 'string' && availablePrograms.trim()
            ? availablePrograms.trim()
            : 'Undergraduate & Graduate Programs',
          `Hello! Welcome to ${cleanName}. How can I help you today?`,
        ]
      );

      await client.query("SELECT set_config('app.current_institution_id', $1, true)", [newId]);
      await seedDefaultRolesForInstitution(newId, client);

      await client.query(
        `INSERT INTO memberships (id, institution_id, user_id, email, full_name, role_name, department, status)
         VALUES ($1, $2, $3, $4, $5, 'Institution Admin', 'Administration', 'Active')`,
        [`mem_${crypto.randomUUID()}`, newId, req.auth!.userId, req.auth!.email, req.auth!.fullName]
      );

      return newId;
    });

    await updateSessionInstitution(req.auth!.sessionId, instId);
    const token = signSessionToken({
      sessionId: req.auth!.sessionId,
      userId: req.auth!.userId,
      email: req.auth!.email,
      fullName: req.auth!.fullName,
      activeInstitutionId: instId,
    });
    setSessionCookie(res, token, isSecureRequest(req));
    const bundle = await getUserAuthBundle(req.auth!.userId, instId);
    return res.status(201).json({ token, ...bundle });
  })
);

router.post(
  '/institutions/switch',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { institutionId } = req.body || {};
    if (typeof institutionId !== 'string' || !institutionId.trim()) {
      return res.status(400).json({ error: 'institutionId is required.' });
    }

    const memRes = await withClient(
      (client) =>
        client.query<{ institution_id: string }>(
          `SELECT m.institution_id
           FROM memberships m
           JOIN institutions i ON i.id = m.institution_id
           WHERE m.user_id = $1 AND m.institution_id = $2 AND m.status = 'Active'
             ${req.auth!.isDemo ? 'AND i.is_demo = TRUE' : ''}`,
          [req.auth!.userId, institutionId.trim()]
        ),
      { userId: req.auth!.userId }
    );
    const membership = memRes.rows[0];
    if (!membership) {
      return res.status(403).json({
        error: req.auth!.isDemo
          ? 'Demo accounts can only switch between demo institutions.'
          : 'You are not authorized to access this institution.',
      });
    }

    await updateSessionInstitution(req.auth!.sessionId, membership.institution_id);
    const token = signSessionToken({
      sessionId: req.auth!.sessionId,
      userId: req.auth!.userId,
      email: req.auth!.email,
      fullName: req.auth!.fullName,
      activeInstitutionId: membership.institution_id,
    });
    setSessionCookie(res, token, isSecureRequest(req));
    const bundle = await getUserAuthBundle(req.auth!.userId, membership.institution_id);
    return res.json({ token, ...bundle });
  })
);

router.get(
  '/institutions/current',
  requireAuth,
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const { instRes, usageRes, storageRes, memberRes } = await withClient(
      async (client) => {
        const [iRes, uRes, sRes, mRes] = await Promise.all([
          client.query<Record<string, unknown>>('SELECT * FROM institutions WHERE id = $1', [instId]),
          client.query<{ total_requests: string; total_tokens: string; estimated_cost_usd: string }>(
            `SELECT COUNT(*)::text AS total_requests,
                    COALESCE(SUM(prompt_tokens + completion_tokens), 0)::text AS total_tokens,
                    COALESCE(SUM(estimated_cost_usd), 0)::text AS estimated_cost_usd
             FROM ai_usage_logs
             WHERE institution_id = $1`,
            [instId]
          ),
          client.query<{ used_bytes: string }>(
            `SELECT COALESCE(SUM(file_size_bytes), 0)::text AS used_bytes
             FROM knowledge_sources
             WHERE institution_id = $1`,
            [instId]
          ),
          client.query<{ count: string }>(
            'SELECT COUNT(*)::text AS count FROM memberships WHERE institution_id = $1',
            [instId]
          ),
        ]);
        return { instRes: iRes, usageRes: uRes, storageRes: sRes, memberRes: mRes };
      },
      { institutionId: instId }
    );

    const u = usageRes.rows[0];
    return res.json({
      institution: serializeInstitution(instRes.rows[0]),
      storageConfigured: isBlobStorageConfigured(),
      usage: {
        total_requests: Number(u?.total_requests || 0),
        total_tokens: Number(u?.total_tokens || 0),
        estimated_cost_usd: Number(u?.estimated_cost_usd || 0),
        storageUsedBytes: Number(storageRes.rows[0]?.used_bytes || 0),
        memberCount: Number(memberRes.rows[0]?.count || 0),
      },
    });
  })
);

// Note: plan_tier, monthly_query_limit, and storage_limit_bytes are intentionally NOT client-writable.
router.patch(
  '/institutions/current',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.auth!.permissions.includes('*') && !req.auth!.permissions.includes('settings:write')) {
      return res.status(403).json({
        error: `Insufficient permissions (settings:write required for role ${req.auth!.roleName}).`,
      });
    }

    const booleanFields = new Set([
      'require_grounding',
      'enable_citations',
      'human_escalation',
      'two_factor_enforced',
      'ip_restriction_enabled',
    ]);
    const jsonFields = new Set(['allowed_domains', 'widget_suggested_questions']);
    const stringFields = new Set([
      'name',
      'type',
      'website',
      'contact_email',
      'phone',
      'address',
      'description',
      'primary_color',
      'accent_color',
      'secondary_color',
      'welcome_message',
      'academic_year',
      'admission_status',
      'available_programs',
      'application_deadline',
      'assistant_name',
      'response_tone',
      'llm_model',
      'language_preference',
      'widget_position',
    ]);
    const numberFields = new Set(['grounding_strictness', 'session_timeout_days']);

    const updates: string[] = [];
    const values: Array<string | number | boolean> = [];

    const body = (req.body || {}) as Record<string, unknown>;
    for (const [key, rawVal] of Object.entries(body)) {
      if (booleanFields.has(key)) {
        if (typeof rawVal === 'boolean' || rawVal === 0 || rawVal === 1) {
          values.push(rawVal === true || rawVal === 1);
          updates.push(`${key} = $${values.length}`);
        }
      } else if (jsonFields.has(key)) {
        let jsonStr: string | null = null;
        if (Array.isArray(rawVal)) {
          jsonStr = JSON.stringify(rawVal.map((v) => String(v)));
        } else if (typeof rawVal === 'string') {
          try {
            const parsed = JSON.parse(rawVal);
            if (Array.isArray(parsed)) jsonStr = JSON.stringify(parsed.map((v) => String(v)));
          } catch {
            jsonStr = null;
          }
        }
        if (jsonStr !== null) {
          values.push(jsonStr);
          updates.push(`${key} = $${values.length}::jsonb`);
        }
      } else if (stringFields.has(key) && typeof rawVal === 'string') {
        if (key === 'widget_position' && !['bottom-right', 'bottom-left'].includes(rawVal)) continue;
        values.push(rawVal);
        updates.push(`${key} = $${values.length}`);
      } else if ((key === 'logo_url' || key === 'banner_url') && typeof rawVal === 'string') {
        const cleanUrl = validateExternalImageUrl(rawVal);
        if (cleanUrl === null) {
          return res.status(400).json({ error: `${key === 'logo_url' ? 'Logo' : 'Banner'} URL must be a valid HTTPS URL.` });
        }
        values.push(cleanUrl);
        updates.push(`${key} = $${values.length}`);
      } else if (numberFields.has(key) && typeof rawVal === 'number' && Number.isFinite(rawVal)) {
        if (key === 'grounding_strictness') {
          values.push(Math.max(0, Math.min(1, rawVal)));
        } else if (key === 'session_timeout_days') {
          values.push(Math.max(1, Math.min(90, Math.round(rawVal))));
        } else {
          values.push(rawVal);
        }
        updates.push(`${key} = $${values.length}`);
      }
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No valid settings fields supplied.' });
    }

    updates.push('updated_at = NOW()');
    values.push(req.auth!.institutionId);

    const updated = await withTransaction(
      async (client) => {
        const resUpdate = await client.query<Record<string, unknown>>(
          `UPDATE institutions SET ${updates.join(', ')} WHERE id = $${values.length} RETURNING *`,
          values
        );
        await client.query(
          `INSERT INTO audit_logs (id, institution_id, actor_name, action, target)
           VALUES ($1, $2, $3, 'Updated institution settings', $4)`,
          [
            crypto.randomUUID(),
            req.auth!.institutionId,
            req.auth!.fullName,
            Object.keys(body).slice(0, 4).join(', '),
          ]
        );
        return resUpdate.rows[0];
      },
      { institutionId: req.auth!.institutionId }
    );

    invalidateInstitutionAiCache(req.auth!.institutionId);
    return res.json({ institution: serializeInstitution(updated) });
  })
);

// Institution Logo / Banner persistent upload (Vercel Blob; zero local temp files / zero DB binaries)
router.post(
  '/institutions/current/media',
  requireAuth,
  imageUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.auth!.permissions.includes('*') && !req.auth!.permissions.includes('settings:write')) {
      return res.status(403).json({
        error: `Insufficient permissions (settings:write required for role ${req.auth!.roleName}).`,
      });
    }
    const kind = req.body?.kind === 'banner' ? 'banner' : 'logo';
    const check = validateImageUpload(req.file?.buffer);
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }
    if (!isBlobStorageConfigured()) {
      return res.status(503).json({
        error: 'Persistent image storage (Vercel Blob) is not configured yet. Connect a Vercel Blob store and set BLOB_READ_WRITE_TOKEN in your environment variables.',
        code: 'STORAGE_NOT_CONFIGURED',
      });
    }

    const instId = req.auth!.institutionId;
    const column = kind === 'banner' ? 'banner_url' : 'logo_url';

    const prevRes = await query<Record<string, string>>(
      `SELECT ${column} AS url FROM institutions WHERE id = $1`,
      [instId]
    );
    const prevUrl = prevRes.rows[0]?.url || '';

    const storagePath = buildSafeMediaPath('institutions', instId, kind, check.format.extension);
    const uploaded = await blobPut(storagePath, req.file!.buffer, {
      access: 'public',
      contentType: check.format.mimeType,
      addRandomSuffix: false,
    });

    const updated = await withTransaction(
      async (client) => {
        const updRes = await client.query<Record<string, unknown>>(
          `UPDATE institutions SET ${column} = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
          [uploaded.url, instId]
        );
        await client.query(
          `INSERT INTO audit_logs (id, institution_id, actor_name, action, target)
           VALUES ($1, $2, $3, $4, $5)`,
          [crypto.randomUUID(), instId, req.auth!.fullName, `Updated institution ${kind}`, storagePath]
        );
        return updRes.rows[0];
      },
      { institutionId: instId }
    );

    if (prevUrl && isVercelBlobUrl(prevUrl)) {
      await blobDel(prevUrl).catch(() => undefined);
    }

    invalidateInstitutionAiCache(instId);
    return res.json({
      institution: serializeInstitution(updated),
      url: uploaded.url,
      kind,
    });
  })
);

router.delete(
  '/institutions/current/media',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!req.auth!.permissions.includes('*') && !req.auth!.permissions.includes('settings:write')) {
      return res.status(403).json({
        error: `Insufficient permissions (settings:write required for role ${req.auth!.roleName}).`,
      });
    }
    const kind = req.query.kind === 'banner' ? 'banner' : 'logo';
    const column = kind === 'banner' ? 'banner_url' : 'logo_url';
    const instId = req.auth!.institutionId;

    const prevRes = await query<Record<string, string>>(
      `SELECT ${column} AS url FROM institutions WHERE id = $1`,
      [instId]
    );
    const prevUrl = prevRes.rows[0]?.url || '';

    const updated = await withTransaction(
      async (client) => {
        const updRes = await client.query<Record<string, unknown>>(
          `UPDATE institutions SET ${column} = '', updated_at = NOW() WHERE id = $1 RETURNING *`,
          [instId]
        );
        await client.query(
          `INSERT INTO audit_logs (id, institution_id, actor_name, action, target)
           VALUES ($1, $2, $3, $4, '')`,
          [crypto.randomUUID(), instId, req.auth!.fullName, `Removed institution ${kind}`]
        );
        return updRes.rows[0];
      },
      { institutionId: instId }
    );

    if (prevUrl && isBlobStorageConfigured() && isVercelBlobUrl(prevUrl)) {
      await blobDel(prevUrl).catch(() => undefined);
    }

    invalidateInstitutionAiCache(instId);
    return res.json({ institution: serializeInstitution(updated) });
  })
);

// Authenticated user personal profile, theme preference, onboarding state & UI preferences
router.patch(
  '/users/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const updates: string[] = [];
    const values: Array<string | boolean> = [];

    if (typeof body.themePreference === 'string' && (body.themePreference === 'dark' || body.themePreference === 'light')) {
      values.push(body.themePreference);
      updates.push(`theme_preference = $${values.length}`);
    }
    if (typeof body.themeOnboardingCompleted === 'boolean') {
      values.push(body.themeOnboardingCompleted);
      updates.push(`theme_onboarding_completed = $${values.length}`);
    }
    if (body.preferences !== undefined) {
      const sanitized = sanitizeUserPreferences(body.preferences);
      values.push(JSON.stringify(sanitized));
      updates.push(`preferences = COALESCE(preferences, '{}'::jsonb) || $${values.length}::jsonb`);
    }

    // Protect identity fields on shared portfolio demo account
    if (!req.auth!.isDemo) {
      if (typeof body.fullName === 'string' && body.fullName.trim().length >= 2 && body.fullName.trim().length <= 120) {
        values.push(body.fullName.trim());
        updates.push(`full_name = $${values.length}`);
      }
      if (typeof body.phone === 'string' && body.phone.trim().length <= 40) {
        values.push(body.phone.trim());
        updates.push(`phone = $${values.length}`);
      }
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No valid user preference fields supplied.' });
    }

    values.push(req.auth!.userId);
    const updRes = await query<{
      id: string;
      email: string;
      full_name: string;
      phone: string;
      avatar_url: string;
      theme_preference: string;
      theme_onboarding_completed: boolean;
      preferences: unknown;
      is_demo: boolean;
    }>(
      `UPDATE users SET ${updates.join(', ')} WHERE id = $${values.length}
       RETURNING id, email, full_name, phone, avatar_url, theme_preference, theme_onboarding_completed, preferences, is_demo`,
      values
    );

    const row = updRes.rows[0];
    return res.json({
      user: {
        id: row.id,
        email: row.email,
        fullName: row.full_name,
        phone: row.phone || '',
        avatarUrl: row.avatar_url || '',
        themePreference: row.theme_preference === 'light' ? 'light' : 'dark',
        themeOnboardingCompleted: Boolean(row.theme_onboarding_completed),
        preferences: sanitizeUserPreferences(row.preferences),
        isDemo: Boolean(row.is_demo),
      },
    });
  })
);

router.post(
  '/users/me/avatar',
  requireAuth,
  imageUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (req.auth!.isDemo) {
      return res.status(403).json({ error: 'Demo accounts cannot change their profile picture.' });
    }
    const check = validateImageUpload(req.file?.buffer);
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }
    if (!isBlobStorageConfigured()) {
      return res.status(503).json({
        error: 'Persistent image storage (Vercel Blob) is not configured yet. Connect a Vercel Blob store and set BLOB_READ_WRITE_TOKEN.',
        code: 'STORAGE_NOT_CONFIGURED',
      });
    }

    const prevRes = await query<{ avatar_url: string }>('SELECT avatar_url FROM users WHERE id = $1', [req.auth!.userId]);
    const prevUrl = prevRes.rows[0]?.avatar_url || '';

    const storagePath = buildSafeMediaPath('users', req.auth!.userId, 'avatar', check.format.extension);
    const uploaded = await blobPut(storagePath, req.file!.buffer, {
      access: 'public',
      contentType: check.format.mimeType,
      addRandomSuffix: false,
    });

    await query('UPDATE users SET avatar_url = $1 WHERE id = $2', [uploaded.url, req.auth!.userId]);
    if (prevUrl && isVercelBlobUrl(prevUrl)) {
      await blobDel(prevUrl).catch(() => undefined);
    }

    return res.json({ avatarUrl: uploaded.url });
  })
);

router.delete(
  '/users/me/avatar',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (req.auth!.isDemo) {
      return res.status(403).json({ error: 'Demo accounts cannot change their profile picture.' });
    }
    const prevRes = await query<{ avatar_url: string }>('SELECT avatar_url FROM users WHERE id = $1', [req.auth!.userId]);
    const prevUrl = prevRes.rows[0]?.avatar_url || '';

    await query("UPDATE users SET avatar_url = '' WHERE id = $1", [req.auth!.userId]);
    if (prevUrl && isBlobStorageConfigured() && isVercelBlobUrl(prevUrl)) {
      await blobDel(prevUrl).catch(() => undefined);
    }
    return res.json({ avatarUrl: '' });
  })
);

router.get(
  '/users/me/sessions',
  requireAuth,
  asyncHandler(async (req, res) => {
    const sessRes = await query<{
      id: string;
      active_institution_id: string;
      institution_name: string;
      created_at: Date;
      expires_at: Date;
    }>(
      `SELECT s.id, s.active_institution_id, i.name AS institution_name, s.created_at, s.expires_at
       FROM sessions s
       JOIN institutions i ON i.id = s.active_institution_id
       WHERE s.user_id = $1 AND s.revoked_at IS NULL AND s.expires_at > NOW()
       ORDER BY s.created_at DESC
       LIMIT 20`,
      [req.auth!.userId]
    );
    return res.json({
      sessions: sessRes.rows.map((s) => ({
        id: s.id,
        active_institution_id: s.active_institution_id,
        institution_name: s.institution_name,
        created_at: s.created_at instanceof Date ? s.created_at.toISOString() : String(s.created_at),
        expires_at: s.expires_at instanceof Date ? s.expires_at.toISOString() : String(s.expires_at),
        isCurrent: s.id === req.auth!.sessionId,
      })),
    });
  })
);

router.post(
  '/users/me/sessions/revoke-others',
  requireAuth,
  asyncHandler(async (req, res) => {
    const revRes = await query(
      `UPDATE sessions
       SET revoked_at = NOW()
       WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`,
      [req.auth!.userId, req.auth!.sessionId]
    );
    return res.json({ ok: true, revokedCount: revRes.rowCount || 0 });
  })
);

router.post(
  '/users/me/change-password',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (req.auth!.isDemo) {
      return res.status(403).json({ error: 'Password changes are disabled on the shared demo account.' });
    }
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
      return res.status(400).json({ error: 'Current password and new password are required.' });
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters.' });
    }
    const userRes = await query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [req.auth!.userId]);
    const user = userRes.rows[0];
    if (!user || !verifyPassword(currentPassword, user.password_hash)) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }
    const nextHash = hashPassword(newPassword);
    await query('UPDATE users SET password_hash = $1 WHERE id = $2', [nextHash, req.auth!.userId]);
    await query(
      `UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`,
      [req.auth!.userId, req.auth!.sessionId]
    );
    return res.json({ ok: true, message: 'Password updated and other active sessions signed out.' });
  })
);

router.post(
  '/leads',
  asyncHandler(async (req, res) => {
    const { name, email, institutionName, message } = req.body || {};
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      typeof email !== 'string' ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      typeof institutionName !== 'string' ||
      !institutionName.trim()
    ) {
      return res.status(400).json({ error: 'Please fill in your name, valid email, and institution name.' });
    }

    await query(
      `INSERT INTO leads (id, name, email, institution_name, message)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        crypto.randomUUID(),
        name.trim(),
        email.trim().toLowerCase(),
        institutionName.trim(),
        typeof message === 'string' ? message.trim() : '',
      ]
    );

    return res.status(201).json({
      ok: true,
      message: 'Thank you! Our education partnerships team will reach out shortly.',
    });
  })
);

export { revokeAllUserSessions };
export default router;
