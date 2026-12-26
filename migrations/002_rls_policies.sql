-- CAMPUS AI — Migration 002: Tenant Row-Level Security (RLS) Policies
--
-- IMPORTANT PRIVILEGE NOTE (Neon PostgreSQL):
-- In Neon, the default `neondb_owner` role is the table owner and BYPASSES RLS unless
-- FORCE ROW LEVEL SECURITY is enabled AND/OR the runtime app connects using a dedicated
-- non-owner role without BYPASSRLS.
--
-- To enforce database-level RLS on top of server-side tenant filtering:
-- 1. Create a non-owner role in Neon SQL Editor:
--      CREATE ROLE campus_app LOGIN PASSWORD '<strong-password>' NOINHERIT;
--      GRANT USAGE ON SCHEMA public TO campus_app;
--      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO campus_app;
--      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO campus_app;
-- 2. Point runtime DATABASE_URL to the campus_app pooled connection string, while keeping
--    DATABASE_URL_UNPOOLED on neondb_owner strictly for running `npm run db:migrate`.
--
-- Note: We intentionally do NOT set FORCE ROW LEVEL SECURITY blindly here so administrative
-- migrations/backups by neondb_owner remain reliable. Multi-tenant isolation is ALWAYS enforced
-- by server-side parameterized queries + membership verification + composite FKs + these RLS
-- policies when running as a non-owner role.

CREATE OR REPLACE FUNCTION current_tenant_id() RETURNS TEXT
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.current_institution_id', true), '');
$$;

-- Helper loop to enable tenant RLS consistently across all institution-scoped tables
DO $$
DECLARE
  tbl TEXT;
  tenant_tables TEXT[] := ARRAY[
    'roles',
    'memberships',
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
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON %I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_%I ON %I FOR ALL USING (institution_id = current_tenant_id()) WITH CHECK (institution_id = current_tenant_id());',
      tbl,
      tbl
    );
  END LOOP;
END $$;
