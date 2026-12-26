-- CAMPUS AI — Migration 001: Complete PostgreSQL Schema
-- Preserves TEXT primary keys for seamless migration and zero frontend API breaking changes.
-- Uses pgvector with vector(768) matching Gemini gemini-embedding-2 (outputDimensionality: 768).

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  checksum TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Core multi-tenant institutions
CREATE TABLE IF NOT EXISTS institutions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL DEFAULT 'College / Higher Education Institution',
  website TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  logo_url TEXT NOT NULL DEFAULT '',
  primary_color TEXT NOT NULL DEFAULT '#171817',
  accent_color TEXT NOT NULL DEFAULT '#B7F357',
  secondary_color TEXT NOT NULL DEFAULT '#8B7CF6',
  welcome_message TEXT NOT NULL DEFAULT 'Hello! Welcome to our institution. How can I help you today?',
  academic_year TEXT NOT NULL DEFAULT '2026 / 2027',
  admission_status TEXT NOT NULL DEFAULT 'Open (Undergraduate & Graduate)',
  available_programs TEXT NOT NULL DEFAULT 'BSc Computer Science, BBA, BIT, BCA',
  application_deadline TEXT NOT NULL DEFAULT 'August 31, 2026',
  assistant_name TEXT NOT NULL DEFAULT 'Campus Assistant',
  response_tone TEXT NOT NULL DEFAULT 'Professional and Friendly',
  llm_model TEXT NOT NULL DEFAULT 'gemini-helium',
  grounding_strictness DOUBLE PRECISION NOT NULL DEFAULT 0.1 CHECK (grounding_strictness >= 0 AND grounding_strictness <= 1),
  require_grounding BOOLEAN NOT NULL DEFAULT TRUE,
  enable_citations BOOLEAN NOT NULL DEFAULT TRUE,
  human_escalation BOOLEAN NOT NULL DEFAULT TRUE,
  language_preference TEXT NOT NULL DEFAULT 'English (Primary)',
  allowed_domains JSONB NOT NULL DEFAULT '["localhost"]'::jsonb,
  widget_position TEXT NOT NULL DEFAULT 'bottom-right' CHECK (widget_position IN ('bottom-right', 'bottom-left')),
  widget_suggested_questions JSONB NOT NULL DEFAULT '["What courses are available?","How much are tuition fees?","Are scholarships available?","How can I apply?"]'::jsonb,
  two_factor_enforced BOOLEAN NOT NULL DEFAULT TRUE,
  session_timeout_days INTEGER NOT NULL DEFAULT 7 CHECK (session_timeout_days >= 1 AND session_timeout_days <= 90),
  ip_restriction_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  plan_tier TEXT NOT NULL DEFAULT 'Enterprise Starter',
  monthly_query_limit INTEGER NOT NULL DEFAULT 5000 CHECK (monthly_query_limit > 0),
  storage_limit_bytes BIGINT NOT NULL DEFAULT 10737418240 CHECK (storage_limit_bytes > 0),
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Users (preserves custom scrypt authentication)
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  avatar_url TEXT NOT NULL DEFAULT '',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Server-side revocable sessions
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  active_institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  revoked_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Hashed single-use password reset tokens
CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Tenant roles & permissions
CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
  UNIQUE (institution_id, name)
);

-- Institution memberships
CREATE TABLE IF NOT EXISTS memberships (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role_name TEXT NOT NULL DEFAULT 'Viewer',
  department TEXT NOT NULL DEFAULT 'Admissions',
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Pending', 'Suspended')),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (institution_id, email),
  UNIQUE (institution_id, id)
);

-- Cryptographic single-use team invitations
CREATE TABLE IF NOT EXISTS invitations (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  membership_id TEXT,
  email TEXT NOT NULL,
  role_name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_invitations_membership_tenant
    FOREIGN KEY (institution_id, membership_id) REFERENCES memberships(institution_id, id) ON DELETE SET NULL
);

-- Students directory & admissions pipeline
CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  program_interest TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'New' CHECK (stage IN ('New', 'Contacted', 'Interested', 'Applied', 'Enrolled')),
  gpa TEXT NOT NULL DEFAULT '',
  intake_term TEXT NOT NULL DEFAULT '2026 / 2027',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (institution_id, id)
);

-- Inquiries CRM
CREATE TABLE IF NOT EXISTS inquiries (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  student_id TEXT,
  student_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  course_interest TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'Website',
  status TEXT NOT NULL DEFAULT 'New' CHECK (status IN ('New', 'Contacted', 'Interested', 'Applied', 'Enrolled')),
  assigned_to TEXT NOT NULL DEFAULT '',
  ai_category TEXT NOT NULL DEFAULT '',
  ai_intent TEXT NOT NULL DEFAULT '',
  ai_summary TEXT NOT NULL DEFAULT '',
  ai_suggested_reply TEXT NOT NULL DEFAULT '',
  follow_up_at TEXT NOT NULL DEFAULT '',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (institution_id, id),
  CONSTRAINT fk_inquiries_student_tenant
    FOREIGN KEY (institution_id, student_id) REFERENCES students(institution_id, id) ON DELETE SET NULL
);

-- Inquiry staff notes
CREATE TABLE IF NOT EXISTS inquiry_notes (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  inquiry_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_inquiry_notes_inquiry_tenant
    FOREIGN KEY (institution_id, inquiry_id) REFERENCES inquiries(institution_id, id) ON DELETE CASCADE
);

-- Knowledge Base documents
CREATE TABLE IF NOT EXISTS knowledge_sources (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Admissions',
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (file_size_bytes >= 0),
  page_count INTEGER NOT NULL DEFAULT 1 CHECK (page_count >= 1),
  chunk_count INTEGER NOT NULL DEFAULT 0 CHECK (chunk_count >= 0),
  status TEXT NOT NULL DEFAULT 'Indexed' CHECK (status IN ('Indexed', 'Processing', 'Failed')),
  uploaded_by TEXT NOT NULL,
  accuracy_score INTEGER NOT NULL DEFAULT 98 CHECK (accuracy_score >= 0 AND accuracy_score <= 100),
  extracted_text TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (institution_id, id)
);

-- Knowledge Base chunks with pgvector embeddings (768 dims matching gemini-embedding-2 outputDimensionality: 768)
CREATE TABLE IF NOT EXISTS document_chunks (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL,
  chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
  page_number INTEGER NOT NULL DEFAULT 1 CHECK (page_number >= 1),
  content TEXT NOT NULL,
  token_estimate INTEGER NOT NULL DEFAULT 0 CHECK (token_estimate >= 0),
  embedding vector(768),
  embedding_model TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (source_id, chunk_index),
  UNIQUE (institution_id, id),
  CONSTRAINT fk_chunks_source_tenant
    FOREIGN KEY (institution_id, source_id) REFERENCES knowledge_sources(institution_id, id) ON DELETE CASCADE
);

-- AI Conversations
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'Internal Assistant',
  student_name TEXT NOT NULL DEFAULT '',
  student_email TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Archived')),
  escalated BOOLEAN NOT NULL DEFAULT FALSE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (institution_id, id)
);

-- Messages within conversations
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content TEXT NOT NULL,
  helpful BOOLEAN,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (institution_id, id),
  CONSTRAINT fk_messages_conversation_tenant
    FOREIGN KEY (institution_id, conversation_id) REFERENCES conversations(institution_id, id) ON DELETE CASCADE
);

-- Grounded citations linked to verified messages, sources, and chunks in the same tenant
CREATE TABLE IF NOT EXISTS ai_citations (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  chunk_id TEXT,
  source_title TEXT NOT NULL,
  page_number INTEGER NOT NULL DEFAULT 1,
  relevance_score DOUBLE PRECISION NOT NULL DEFAULT 0.9,
  excerpt TEXT NOT NULL DEFAULT '',
  CONSTRAINT fk_citations_message_tenant
    FOREIGN KEY (institution_id, message_id) REFERENCES messages(institution_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_citations_source_tenant
    FOREIGN KEY (institution_id, source_id) REFERENCES knowledge_sources(institution_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_citations_chunk_tenant
    FOREIGN KEY (institution_id, chunk_id) REFERENCES document_chunks(institution_id, id) ON DELETE SET NULL
);

-- Automations & Workflows
CREATE TABLE IF NOT EXISTS workflows (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  trigger_type TEXT NOT NULL,
  condition_expr TEXT NOT NULL DEFAULT '',
  action_type TEXT NOT NULL,
  prompt_instructions TEXT NOT NULL DEFAULT '',
  output_mapping TEXT NOT NULL DEFAULT 'course_category',
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Paused')),
  run_count INTEGER NOT NULL DEFAULT 0 CHECK (run_count >= 0),
  last_run_at TIMESTAMPTZ,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (institution_id, id)
);

-- Workflow execution logs
CREATE TABLE IF NOT EXISTS workflow_executions (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  workflow_id TEXT NOT NULL,
  workflow_name TEXT NOT NULL,
  trigger_event TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Completed' CHECK (status IN ('Completed', 'Failed', 'Running')),
  duration_ms INTEGER NOT NULL DEFAULT 850 CHECK (duration_ms >= 0),
  output_summary TEXT NOT NULL DEFAULT '',
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_executions_workflow_tenant
    FOREIGN KEY (institution_id, workflow_id) REFERENCES workflows(institution_id, id) ON DELETE CASCADE
);

-- Notifications
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'system',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  actor_name TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- AI Usage & Cost Logs
CREATE TABLE IF NOT EXISTS ai_usage_logs (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  operation TEXT NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
  completion_tokens INTEGER NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
  estimated_cost_usd NUMERIC(10, 6) NOT NULL DEFAULT 0 CHECK (estimated_cost_usd >= 0),
  latency_ms INTEGER NOT NULL DEFAULT 0 CHECK (latency_ms >= 0),
  status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'error')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Public marketing leads
CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  institution_name TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Performance & tenant-isolation indexes
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_memberships_user_status ON memberships(user_id, status);
CREATE INDEX IF NOT EXISTS idx_memberships_email ON memberships(LOWER(email));
CREATE INDEX IF NOT EXISTS idx_invitations_email ON invitations(LOWER(email), accepted_at);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_inquiries_inst ON inquiries(institution_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inquiry_notes_inq ON inquiry_notes(institution_id, inquiry_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_students_inst ON students(institution_id, stage, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_knowledge_inst ON knowledge_sources(institution_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chunks_inst_src ON document_chunks(institution_id, source_id, chunk_index);
CREATE INDEX IF NOT EXISTS idx_conv_inst ON conversations(institution_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_msg_conv ON messages(institution_id, conversation_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_citations_msg ON ai_citations(institution_id, message_id);
CREATE INDEX IF NOT EXISTS idx_citations_src ON ai_citations(institution_id, source_id);
CREATE INDEX IF NOT EXISTS idx_workflows_inst ON workflows(institution_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_executions_inst ON workflow_executions(institution_id, executed_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_inst ON notifications(institution_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_inst ON audit_logs(institution_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_usage_inst ON ai_usage_logs(institution_id, created_at DESC);

-- HNSW cosine-similarity index for pgvector retrieval
CREATE INDEX IF NOT EXISTS idx_document_chunks_embedding_hnsw
  ON document_chunks USING hnsw (embedding vector_cosine_ops)
  WHERE embedding IS NOT NULL;
