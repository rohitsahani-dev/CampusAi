-- CAMPUS AI — Migration 003: Least-Privilege Runtime Role (`campus_app`) & Hardened RLS Policies
--
-- Creates a non-owner, non-superuser, NOBYPASSRLS runtime role (`campus_app`) with NOLOGIN so
-- zero passwords are ever stored in migrations or source control.
--
-- After applying this migration, enable LOGIN with a strong generated password in Neon SQL Editor:
--   ALTER ROLE campus_app LOGIN PASSWORD '<strong-unique-password>';
-- Then set AI Studio Secret `DATABASE_URL` to the pooled `campus_app` connection string, while
-- keeping `DATABASE_URL_UNPOOLED` on `neondb_owner` strictly for migrations.

CREATE OR REPLACE FUNCTION current_app_user_id() RETURNS TEXT
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.current_user_id', true), '');
$$;

-- Create dedicated non-owner runtime role without password (safe for version control)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campus_app') THEN
    CREATE ROLE campus_app NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  ELSE
    ALTER ROLE campus_app NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END $$;

-- Lock down schema privileges: runtime can resolve objects only, never CREATE/ALTER/DROP
REVOKE CREATE ON SCHEMA public FROM campus_app;
GRANT USAGE ON SCHEMA public TO campus_app;

-- Revoke broad defaults and grant strictly minimum table privileges
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM campus_app;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM campus_app;

-- Migration history: read-only for health checks (only owner via DATABASE_URL_UNPOOLED writes)
GRANT SELECT ON TABLE schema_migrations TO campus_app;

-- Append-only audit logs and marketing leads
GRANT SELECT, INSERT ON TABLE audit_logs, leads TO campus_app;

-- Global core tables: no DELETE privilege for runtime role
GRANT SELECT, INSERT, UPDATE ON TABLE institutions, users TO campus_app;

-- Standard operational & security tables (all tenant tables remain RLS-protected)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  sessions,
  password_resets,
  roles,
  memberships,
  invitations,
  students,
  inquiries,
  inquiry_notes,
  knowledge_sources,
  document_chunks,
  conversations,
  messages,
  ai_citations,
  workflows,
  workflow_executions,
  notifications,
  ai_usage_logs
TO campus_app;

-- Keep future owner-created tables readable/writable without TRUNCATE/REFERENCES/TRIGGER
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO campus_app;

-- Scoped helper for cryptographic pre-tenant invitation redemption during signup
CREATE OR REPLACE FUNCTION lookup_invitation_by_token_hash(p_token_hash TEXT)
RETURNS TABLE (
  id TEXT,
  institution_id TEXT,
  membership_id TEXT,
  email TEXT,
  role_name TEXT,
  expires_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT i.id, i.institution_id, i.membership_id, i.email, i.role_name, i.expires_at, i.accepted_at
  FROM public.invitations i
  WHERE i.token_hash = p_token_hash
    AND i.accepted_at IS NULL
    AND i.expires_at > NOW()
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION lookup_invitation_by_token_hash(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lookup_invitation_by_token_hash(TEXT) TO campus_app;
GRANT EXECUTE ON FUNCTION current_tenant_id() TO campus_app;
GRANT EXECUTE ON FUNCTION current_app_user_id() TO campus_app;

-- Harden `memberships` policies:
--   SELECT: allow tenant-scoped reads OR authenticated user's own active membership lookup
--   INSERT/UPDATE/DELETE: strictly require matching tenant context (blocks self-role escalation)
DROP POLICY IF EXISTS tenant_isolation_memberships ON memberships;
DROP POLICY IF EXISTS memberships_select_policy ON memberships;
DROP POLICY IF EXISTS memberships_insert_policy ON memberships;
DROP POLICY IF EXISTS memberships_update_policy ON memberships;
DROP POLICY IF EXISTS memberships_delete_policy ON memberships;

CREATE POLICY memberships_select_policy ON memberships
  FOR SELECT
  USING (institution_id = current_tenant_id() OR user_id = current_app_user_id());

CREATE POLICY memberships_insert_policy ON memberships
  FOR INSERT
  WITH CHECK (institution_id = current_tenant_id());

CREATE POLICY memberships_update_policy ON memberships
  FOR UPDATE
  USING (institution_id = current_tenant_id())
  WITH CHECK (institution_id = current_tenant_id());

CREATE POLICY memberships_delete_policy ON memberships
  FOR DELETE
  USING (institution_id = current_tenant_id());

-- Ensure all remaining 15 tenant tables enforce strict tenant-only RLS for ALL commands
DO $$
DECLARE
  tbl TEXT;
  strict_tenant_tables TEXT[] := ARRAY[
    'roles',
    'invitations',
    'students',
    'inquiries',
    'inquiry_notes',
    'knowledge_sources',
    'document_chunks',
    'conversations',
    'messages',
    'ai_citations',
    'workflows',
    'workflow_executions',
    'notifications',
    'audit_logs',
    'ai_usage_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY strict_tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON %I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_%I ON %I FOR ALL USING (institution_id = current_tenant_id()) WITH CHECK (institution_id = current_tenant_id());',
      tbl,
      tbl
    );
  END LOOP;
END $$;
