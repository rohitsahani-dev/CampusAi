# CAMPUS AI — Neon PostgreSQL Migration Guide

## Required Environment Variables

Set these in **AI Studio Settings → Secrets** (or your production host's secret manager). Never commit real credentials or write them into source files.

- `DATABASE_URL` — Neon pooled connection string (`-pooler` hostname) with `?sslmode=require&channel_binding=require`
- `DATABASE_URL_UNPOOLED` — Neon direct connection string for migrations and bulk imports
- `SESSION_SECRET` — Cryptographically random secret (32+ characters; e.g. `openssl rand -hex 48`)
- `GEMINI_API_KEY` — Gemini API key for server-side grounded RAG chat, embeddings, and inquiry analysis
- `APP_URL` — Public origin URL for CSRF/Origin verification and links
- `ALLOW_DEMO_LOGIN` — Keep `false` in production (only set `true` in isolated demo environments)

## Schema Migrations

Run version-controlled, checksum-verified migrations against `DATABASE_URL_UNPOOLED`:

```bash
npm run db:migrate
```

Migrations live in `migrations/`:
- `001_initial_schema.sql` — All 18 domain tables + `schema_migrations`, `sessions`, `invitations`, `password_resets`, tenant-aware composite foreign keys, constraints, indexes, and `pgvector` HNSW index (`vector(768)` matching `gemini-embedding-2` with `outputDimensionality: 768`).
- `002_rls_policies.sql` — Row-Level Security policies using `current_setting('app.current_institution_id', true)`.
- `003_rls_hardening.sql` — Creates the non-owner, non-superuser, `NOBYPASSRLS` runtime role `campus_app` (`NOLOGIN`, zero passwords in version control), revokes `CREATE` on `public`, applies least-privilege table grants (`schema_migrations` read-only, `audit_logs`/`leads` append-only, no `DELETE` on `users`/`institutions`), adds the `SECURITY DEFINER` `lookup_invitation_by_token_hash()` helper, and hardens `memberships` policies to prevent role escalation outside tenant context.

## Importing Existing SQLite Data

A WAL-checkpointed backup of the original SQLite database is preserved at:

```
data/backups/campus_ai.backup.db
```

Once `DATABASE_URL_UNPOOLED` is configured and `npm run db:migrate` completes, run the idempotent data migration:

```bash
npm run db:migrate-sqlite
```

This preserves all existing IDs, password hashes, memberships, documents, chunks, conversations, citations, workflows, notifications, and audit logs while verifying exact row counts.

## Enforcing Database-Level RLS with the Non-Owner `campus_app` Role

In Neon, `neondb_owner` owns all tables and has `BYPASSRLS` privileges. Migration `003_rls_hardening.sql` creates the restricted `campus_app` role (`NOLOGIN`, `NOINHERIT`, `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOBYPASSRLS`) and configures all table grants and RLS policies automatically.

To complete the runtime cutover:

1. In the **Neon SQL Editor**, enable login on `campus_app` with a strong, unique password generated locally (e.g. `openssl rand -base64 32`):
   ```sql
   ALTER ROLE campus_app LOGIN PASSWORD '<strong-unique-password>';
   ```
2. Update **`DATABASE_URL`** in **AI Studio Settings → Secrets** to the pooled `campus_app` connection string (same Neon `-pooler` host and database name, replacing the user/password with `campus_app` and your new password, keeping `?sslmode=require&channel_binding=require`).
3. Keep **`DATABASE_URL_UNPOOLED`** on **`neondb_owner`** strictly for running `npm run db:migrate` (the server automatically skips startup DDL when running as a non-owner role).
4. Restart the app and confirm `GET /api/health` returns `200 OK`.

