import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';
import { formatPgVector, getRequiredDatabaseUrl, resolveSslConfig } from '../pg.ts';

const { Client } = pg;

const DEFAULT_SOURCE_DB = path.resolve(process.cwd(), 'data/backups/campus_ai.backup.db');
const FALLBACK_SOURCE_DB = path.resolve(process.cwd(), 'data/campus_ai.db');

export interface SqliteImportOptions {
  onlyIfEmpty?: boolean;
}

export interface SqliteImportResult {
  skipped: boolean;
  reason?: string;
  report: Record<string, { source: number; inserted: number; targetTotal: number; skipped: number }>;
  warnings: string[];
}

function toBool(v: unknown, fallback = false): boolean {
  if (v === null || v === undefined) return fallback;
  return v === 1 || v === true || v === '1' || v === 'true';
}

function toBoolOrNull(v: unknown): boolean | null {
  if (v === null || v === undefined) return null;
  return toBool(v);
}

function toIsoOrNow(v: unknown): string {
  if (typeof v === 'string' && v.trim()) {
    const parsed = new Date(v.includes('T') ? v : v.replace(' ', 'T') + 'Z');
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return new Date().toISOString();
}

function toIsoOrNull(v: unknown): string | null {
  if (!v || (typeof v === 'string' && !v.trim())) return null;
  return toIsoOrNow(v);
}

function safeJsonString(v: unknown, fallback: string): string {
  if (typeof v !== 'string' || !v.trim()) return fallback;
  try {
    JSON.parse(v);
    return v;
  } catch {
    return fallback;
  }
}

export async function migrateSqliteToPostgres(options?: SqliteImportOptions): Promise<SqliteImportResult> {
  const sourcePath = process.env.SQLITE_BACKUP_PATH
    ? path.resolve(process.env.SQLITE_BACKUP_PATH)
    : fs.existsSync(DEFAULT_SOURCE_DB)
      ? DEFAULT_SOURCE_DB
      : FALLBACK_SOURCE_DB;

  if (!fs.existsSync(sourcePath)) {
    throw new Error(`SQLite source file not found at ${sourcePath}`);
  }

  const connectionString = getRequiredDatabaseUrl(true);
  const pgClient = new Client({
    connectionString,
    ssl: resolveSslConfig(connectionString),
  });

  await pgClient.connect();
  const report: Record<string, { source: number; inserted: number; targetTotal: number; skipped: number }> = {};
  const warnings: string[] = [];

  if (options?.onlyIfEmpty) {
    const checkRes = await pgClient.query<{ c: string }>('SELECT COUNT(*)::text AS c FROM institutions');
    if (Number(checkRes.rows[0]?.c || 0) > 0) {
      await pgClient.end();
      return { skipped: true, reason: 'institutions table already populated', report, warnings };
    }
  }

  const sqlite = new DatabaseSync(sourcePath, { open: true, readOnly: true });

  try {
    console.log(`Reading SQLite snapshot from: ${sourcePath}`);
    await pgClient.query('BEGIN');

    // Helper to track counts
    const track = async (table: string, sourceCount: number, inserted: number) => {
      const res = await pgClient.query<{ c: string }>(`SELECT COUNT(*)::text AS c FROM ${table}`);
      report[table] = {
        source: sourceCount,
        inserted,
        targetTotal: Number(res.rows[0]?.c || 0),
        skipped: sourceCount - inserted,
      };
    };

    // 1. institutions
    const institutions = sqlite.prepare('SELECT * FROM institutions').all() as Array<Record<string, unknown>>;
    let ins = 0;
    for (const r of institutions) {
      const res = await pgClient.query(
        `INSERT INTO institutions (
          id, name, slug, type, website, contact_email, phone, address, description, logo_url,
          primary_color, accent_color, secondary_color, welcome_message, academic_year,
          admission_status, available_programs, application_deadline, assistant_name,
          response_tone, llm_model, grounding_strictness, require_grounding, enable_citations,
          human_escalation, language_preference, allowed_domains, widget_position,
          widget_suggested_questions, two_factor_enforced, session_timeout_days,
          ip_restriction_enabled, plan_tier, monthly_query_limit, storage_limit_bytes,
          is_demo, created_at, updated_at
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
          $11,$12,$13,$14,$15,$16,$17,$18,$19,
          $20,$21,$22,$23,$24,$25,$26,$27::jsonb,$28,
          $29::jsonb,$30,$31,$32,$33,$34,$35,$36,$37,$38
        ) ON CONFLICT (id) DO NOTHING`,
        [
          r.id, r.name, r.slug, r.type || 'College / Higher Education Institution',
          r.website || '', r.contact_email || '', r.phone || '', r.address || '',
          r.description || '', r.logo_url || '', r.primary_color || '#171817',
          r.accent_color || '#B7F357', r.secondary_color || '#8B7CF6',
          r.welcome_message || 'Hello! How can I help you today?',
          r.academic_year || '2026 / 2027', r.admission_status || 'Open',
          r.available_programs || '', r.application_deadline || '',
          r.assistant_name || 'Campus Assistant', r.response_tone || 'Professional and Friendly',
          r.llm_model || 'gemini-helium', Number(r.grounding_strictness ?? 0.1),
          toBool(r.require_grounding, true), toBool(r.enable_citations, true),
          toBool(r.human_escalation, true), r.language_preference || 'English (Primary)',
          safeJsonString(r.allowed_domains, '["localhost"]'),
          r.widget_position === 'bottom-left' ? 'bottom-left' : 'bottom-right',
          safeJsonString(r.widget_suggested_questions, '[]'),
          toBool(r.two_factor_enforced, true), Math.max(1, Math.min(90, Number(r.session_timeout_days ?? 7))),
          toBool(r.ip_restriction_enabled, false), r.plan_tier || 'Enterprise Starter',
          Math.max(1, Number(r.monthly_query_limit ?? 5000)),
          Math.max(1, Number(r.storage_limit_bytes ?? 10737418240)),
          toBool(r.is_demo, false), toIsoOrNow(r.created_at), toIsoOrNow(r.updated_at),
        ]
      );
      ins += res.rowCount || 0;
    }
    await track('institutions', institutions.length, ins);

    // 2. users
    const users = sqlite.prepare('SELECT * FROM users').all() as Array<Record<string, unknown>>;
    ins = 0;
    for (const r of users) {
      const res = await pgClient.query(
        `INSERT INTO users (id, email, password_hash, full_name, avatar_url, is_demo, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
        [r.id, String(r.email).toLowerCase(), r.password_hash, r.full_name, r.avatar_url || '', toBool(r.is_demo), toIsoOrNow(r.created_at)]
      );
      ins += res.rowCount || 0;
    }
    await track('users', users.length, ins);

    // 3. roles
    const roles = sqlite.prepare('SELECT * FROM roles').all() as Array<Record<string, unknown>>;
    ins = 0;
    for (const r of roles) {
      const res = await pgClient.query(
        `INSERT INTO roles (id, institution_id, name, description, permissions)
         VALUES ($1,$2,$3,$4,$5::jsonb) ON CONFLICT (id) DO NOTHING`,
        [r.id, r.institution_id, r.name, r.description || '', safeJsonString(r.permissions, '[]')]
      );
      ins += res.rowCount || 0;
    }
    await track('roles', roles.length, ins);

    // 4. memberships
    const memberships = sqlite.prepare('SELECT * FROM memberships').all() as Array<Record<string, unknown>>;
    ins = 0;
    for (const r of memberships) {
      const res = await pgClient.query(
        `INSERT INTO memberships (id, institution_id, user_id, email, full_name, role_name, department, status, last_active_at, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO NOTHING`,
        [
          r.id, r.institution_id, r.user_id || null, String(r.email).toLowerCase(),
          r.full_name, r.role_name || 'Viewer', r.department || 'Admissions',
          r.status || 'Active', toIsoOrNow(r.last_active_at), toIsoOrNow(r.created_at),
        ]
      );
      ins += res.rowCount || 0;
    }
    await track('memberships', memberships.length, ins);

    // 5. students
    const students = sqlite.prepare('SELECT * FROM students').all() as Array<Record<string, unknown>>;
    ins = 0;
    for (const r of students) {
      const res = await pgClient.query(
        `INSERT INTO students (id, institution_id, full_name, email, phone, location, program_interest, stage, gpa, intake_term, is_demo, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (id) DO NOTHING`,
        [
          r.id, r.institution_id, r.full_name, r.email, r.phone || '', r.location || '',
          r.program_interest || '', r.stage || 'New', r.gpa || '', r.intake_term || '2026 / 2027',
          toBool(r.is_demo), toIsoOrNow(r.created_at), toIsoOrNow(r.updated_at),
        ]
      );
      ins += res.rowCount || 0;
    }
    await track('students', students.length, ins);

    // 6. inquiries
    const inquiries = sqlite.prepare('SELECT * FROM inquiries').all() as Array<Record<string, unknown>>;
    ins = 0;
    for (const r of inquiries) {
      const res = await pgClient.query(
        `INSERT INTO inquiries (
          id, institution_id, student_id, student_name, email, phone, location,
          course_interest, source, status, assigned_to, ai_category, ai_intent,
          ai_summary, ai_suggested_reply, follow_up_at, is_demo, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
        ON CONFLICT (id) DO NOTHING`,
        [
          r.id, r.institution_id, r.student_id || null, r.student_name, r.email, r.phone || '',
          r.location || '', r.course_interest || '', r.source || 'Website', r.status || 'New',
          r.assigned_to || '', r.ai_category || '', r.ai_intent || '', r.ai_summary || '',
          r.ai_suggested_reply || '', r.follow_up_at || '', toBool(r.is_demo),
          toIsoOrNow(r.created_at), toIsoOrNow(r.updated_at),
        ]
      );
      ins += res.rowCount || 0;
    }
    await track('inquiries', inquiries.length, ins);

    // 7. inquiry_notes
    const notes = sqlite.prepare('SELECT * FROM inquiry_notes').all() as Array<Record<string, unknown>>;
    ins = 0;
    for (const r of notes) {
      const res = await pgClient.query(
        `INSERT INTO inquiry_notes (id, institution_id, inquiry_id, author_name, content, created_at)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
        [r.id, r.institution_id, r.inquiry_id, r.author_name, r.content, toIsoOrNow(r.created_at)]
      );
      ins += res.rowCount || 0;
    }
    await track('inquiry_notes', notes.length, ins);

    // 8. knowledge_sources
    const sources = sqlite.prepare('SELECT * FROM knowledge_sources').all() as Array<Record<string, unknown>>;
    ins = 0;
    for (const r of sources) {
      const res = await pgClient.query(
        `INSERT INTO knowledge_sources (
          id, institution_id, title, category, file_name, mime_type, file_size_bytes,
          page_count, chunk_count, status, uploaded_by, accuracy_score, extracted_text,
          error_message, is_demo, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
        ON CONFLICT (id) DO NOTHING`,
        [
          r.id, r.institution_id, r.title, r.category || 'Admissions', r.file_name,
          r.mime_type || 'application/pdf', Math.max(0, Number(r.file_size_bytes ?? 0)),
          Math.max(1, Number(r.page_count ?? 1)), Math.max(0, Number(r.chunk_count ?? 0)),
          r.status || 'Indexed', r.uploaded_by, Math.max(0, Math.min(100, Number(r.accuracy_score ?? 98))),
          r.extracted_text || '', r.error_message || '', toBool(r.is_demo),
          toIsoOrNow(r.created_at), toIsoOrNow(r.updated_at),
        ]
      );
      ins += res.rowCount || 0;
    }
    await track('knowledge_sources', sources.length, ins);

    // 9. document_chunks (migrate valid 768-dim vectors only; report any mismatched dimensions)
    const chunks = sqlite.prepare('SELECT * FROM document_chunks').all() as Array<Record<string, unknown>>;
    ins = 0;
    for (const r of chunks) {
      let embeddingSqlVal: string | null = null;
      let embeddingModel: string | null = null;
      if (typeof r.embedding_json === 'string' && r.embedding_json.trim()) {
        try {
          const parsed = JSON.parse(r.embedding_json);
          if (Array.isArray(parsed) && parsed.length === 768) {
            embeddingSqlVal = formatPgVector(parsed);
            embeddingModel = 'gemini-embedding-2';
          } else {
            warnings.push(`Chunk ${r.id}: embedding length ${Array.isArray(parsed) ? parsed.length : 'invalid'} != 768 (left NULL; reindex to regenerate)`);
          }
        } catch {
          warnings.push(`Chunk ${r.id}: invalid embedding_json (left NULL)`);
        }
      }
      const res = await pgClient.query(
        `INSERT INTO document_chunks (
          id, institution_id, source_id, chunk_index, page_number, content,
          token_estimate, embedding, embedding_model, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::vector,$9,$10)
        ON CONFLICT (id) DO NOTHING`,
        [
          r.id, r.institution_id, r.source_id, Number(r.chunk_index ?? 0),
          Math.max(1, Number(r.page_number ?? 1)), r.content, Math.max(0, Number(r.token_estimate ?? 0)),
          embeddingSqlVal, embeddingModel, toIsoOrNow(r.created_at),
        ]
      );
      ins += res.rowCount || 0;
    }
    await track('document_chunks', chunks.length, ins);

    // 10. conversations
    const conversations = sqlite.prepare('SELECT * FROM conversations').all() as Array<Record<string, unknown>>;
    ins = 0;
    for (const r of conversations) {
      const res = await pgClient.query(
        `INSERT INTO conversations (id, institution_id, title, channel, student_name, student_email, status, escalated, is_demo, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (id) DO NOTHING`,
        [
          r.id, r.institution_id, r.title, r.channel || 'Internal Assistant',
          r.student_name || '', r.student_email || '', r.status || 'Active',
          toBool(r.escalated), toBool(r.is_demo), toIsoOrNow(r.created_at), toIsoOrNow(r.updated_at),
        ]
      );
      ins += res.rowCount || 0;
    }
    await track('conversations', conversations.length, ins);

    // 11. messages
    const messages = sqlite.prepare('SELECT * FROM messages').all() as Array<Record<string, unknown>>;
    ins = 0;
    for (const r of messages) {
      const res = await pgClient.query(
        `INSERT INTO messages (id, institution_id, conversation_id, role, content, helpful, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
        [r.id, r.institution_id, r.conversation_id, r.role, r.content, toBoolOrNull(r.helpful), toIsoOrNow(r.created_at)]
      );
      ins += res.rowCount || 0;
    }
    await track('messages', messages.length, ins);

    // 12. ai_citations
    const citations = sqlite.prepare('SELECT * FROM ai_citations').all() as Array<Record<string, unknown>>;
    ins = 0;
    for (const r of citations) {
      const res = await pgClient.query(
        `INSERT INTO ai_citations (id, institution_id, message_id, source_id, chunk_id, source_title, page_number, relevance_score, excerpt)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (id) DO NOTHING`,
        [
          r.id, r.institution_id, r.message_id, r.source_id, r.chunk_id || null,
          r.source_title, Math.max(1, Number(r.page_number ?? 1)), Number(r.relevance_score ?? 0.9), r.excerpt || '',
        ]
      );
      ins += res.rowCount || 0;
    }
    await track('ai_citations', citations.length, ins);

    // 13. workflows
    const workflows = sqlite.prepare('SELECT * FROM workflows').all() as Array<Record<string, unknown>>;
    ins = 0;
    for (const r of workflows) {
      const res = await pgClient.query(
        `INSERT INTO workflows (
          id, institution_id, name, description, trigger_type, condition_expr, action_type,
          prompt_instructions, output_mapping, status, run_count, last_run_at, is_demo, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (id) DO NOTHING`,
        [
          r.id, r.institution_id, r.name, r.description || '', r.trigger_type, r.condition_expr || '',
          r.action_type, r.prompt_instructions || '', r.output_mapping || 'course_category',
          r.status || 'Active', Math.max(0, Number(r.run_count ?? 0)), toIsoOrNull(r.last_run_at),
          toBool(r.is_demo), toIsoOrNow(r.created_at),
        ]
      );
      ins += res.rowCount || 0;
    }
    await track('workflows', workflows.length, ins);

    // 14. workflow_executions
    const execs = sqlite.prepare('SELECT * FROM workflow_executions').all() as Array<Record<string, unknown>>;
    ins = 0;
    for (const r of execs) {
      const res = await pgClient.query(
        `INSERT INTO workflow_executions (id, institution_id, workflow_id, workflow_name, trigger_event, status, duration_ms, output_summary, executed_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (id) DO NOTHING`,
        [
          r.id, r.institution_id, r.workflow_id, r.workflow_name, r.trigger_event,
          r.status || 'Completed', Math.max(0, Number(r.duration_ms ?? 0)), r.output_summary || '', toIsoOrNow(r.executed_at),
        ]
      );
      ins += res.rowCount || 0;
    }
    await track('workflow_executions', execs.length, ins);

    // 15. notifications
    const notifs = sqlite.prepare('SELECT * FROM notifications').all() as Array<Record<string, unknown>>;
    ins = 0;
    for (const r of notifs) {
      const res = await pgClient.query(
        `INSERT INTO notifications (id, institution_id, title, description, category, is_read, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
        [r.id, r.institution_id, r.title, r.description, r.category || 'system', toBool(r.is_read), toIsoOrNow(r.created_at)]
      );
      ins += res.rowCount || 0;
    }
    await track('notifications', notifs.length, ins);

    // 16. audit_logs
    const audits = sqlite.prepare('SELECT * FROM audit_logs').all() as Array<Record<string, unknown>>;
    ins = 0;
    for (const r of audits) {
      const res = await pgClient.query(
        `INSERT INTO audit_logs (id, institution_id, actor_name, action, target, created_at)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
        [r.id, r.institution_id, r.actor_name, r.action, r.target || '', toIsoOrNow(r.created_at)]
      );
      ins += res.rowCount || 0;
    }
    await track('audit_logs', audits.length, ins);

    // 17. ai_usage_logs
    const usage = sqlite.prepare('SELECT * FROM ai_usage_logs').all() as Array<Record<string, unknown>>;
    ins = 0;
    for (const r of usage) {
      const res = await pgClient.query(
        `INSERT INTO ai_usage_logs (id, institution_id, model, operation, prompt_tokens, completion_tokens, estimated_cost_usd, latency_ms, status, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO NOTHING`,
        [
          r.id, r.institution_id, r.model, r.operation, Math.max(0, Number(r.prompt_tokens ?? 0)),
          Math.max(0, Number(r.completion_tokens ?? 0)), Math.max(0, Number(r.estimated_cost_usd ?? 0)),
          Math.max(0, Number(r.latency_ms ?? 0)), r.status === 'error' ? 'error' : 'success', toIsoOrNow(r.created_at),
        ]
      );
      ins += res.rowCount || 0;
    }
    await track('ai_usage_logs', usage.length, ins);

    // 18. leads
    const leads = sqlite.prepare('SELECT * FROM leads').all() as Array<Record<string, unknown>>;
    ins = 0;
    for (const r of leads) {
      const res = await pgClient.query(
        `INSERT INTO leads (id, name, email, institution_name, message, created_at)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
        [r.id, r.name, String(r.email).toLowerCase(), r.institution_name, r.message || '', toIsoOrNow(r.created_at)]
      );
      ins += res.rowCount || 0;
    }
    await track('leads', leads.length, ins);

    await pgClient.query('COMMIT');

    console.log('\nMigration Report:');
    console.table(report);
    if (warnings.length > 0) {
      console.warn('\nWarnings:');
      for (const w of warnings) console.warn(`- ${w}`);
    }
    return { skipped: false, report, warnings };
  } catch (err) {
    await pgClient.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    sqlite.close();
    await pgClient.end();
  }
}

const isCliEntry = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isCliEntry) {
  migrateSqliteToPostgres().catch((err) => {
    console.error('SQLite-to-PostgreSQL migration failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
