export type AppRoute =
  | 'landing'
  | 'signin'
  | 'signup'
  | 'forgot-password'
  | 'onboarding'
  | 'overview'
  | 'ai-assistant'
  | 'inquiries'
  | 'students'
  | 'knowledge'
  | 'analytics'
  | 'automations'
  | 'team'
  | 'settings'
  | 'widget-studio'
  | 'public-widget';

export interface UserNotificationPrefs {
  email: boolean;
  inApp: boolean;
  announcements: boolean;
  assignments: boolean;
  aiSystem: boolean;
}

export interface UserPreferences {
  defaultRoute?: AppRoute;
  sidebarCollapsed?: boolean;
  timezone?: string;
  dateFormat?: 'YYYY-MM-DD' | 'DD/MM/YYYY' | 'MM/DD/YYYY';
  language?: 'en' | 'en-ne' | 'ne';
  notifications?: Partial<UserNotificationPrefs>;
}

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  phone?: string;
  avatarUrl?: string;
  themePreference?: 'dark' | 'light';
  themeOnboardingCompleted?: boolean;
  preferences?: UserPreferences;
  isDemo: boolean;
}

export interface ActiveSessionSummary {
  id: string;
  active_institution_id: string;
  institution_name: string;
  created_at: string;
  expires_at: string;
  isCurrent: boolean;
}

export interface Institution {
  id: string;
  name: string;
  slug: string;
  type: string;
  website: string;
  contact_email: string;
  phone: string;
  address: string;
  description: string;
  logo_url?: string;
  banner_url?: string;
  primary_color: string;
  accent_color: string;
  secondary_color: string;
  welcome_message: string;
  academic_year: string;
  admission_status: string;
  available_programs: string;
  application_deadline: string;
  assistant_name: string;
  response_tone: string;
  llm_model: string;
  grounding_strictness: number;
  require_grounding: number;
  enable_citations: number;
  human_escalation: number;
  language_preference: string;
  allowed_domains: string;
  widget_position: string;
  widget_suggested_questions: string;
  two_factor_enforced: number;
  session_timeout_days: number;
  ip_restriction_enabled: number;
  plan_tier: string;
  monthly_query_limit: number;
  storage_limit_bytes: number;
  is_demo: number;
}

export interface MembershipSummary {
  institution_id: string;
  role_name: string;
  department: string;
  status: string;
  institution_name: string;
  institution_slug: string;
  institution_type: string;
  institution_logo_url?: string;
}

export interface Inquiry {
  id: string;
  institution_id: string;
  student_id: string | null;
  student_name: string;
  email: string;
  phone: string;
  location: string;
  course_interest: string;
  source: string;
  status: 'New' | 'Contacted' | 'Interested' | 'Applied' | 'Enrolled';
  assigned_to: string;
  ai_category: string;
  ai_intent: string;
  ai_summary: string;
  ai_suggested_reply: string;
  follow_up_at: string;
  is_demo: number;
  created_at: string;
  updated_at: string;
}

export interface InquiryNote {
  id: string;
  inquiry_id: string;
  author_name: string;
  content: string;
  created_at: string;
}

export interface StudentRecord {
  id: string;
  institution_id: string;
  full_name: string;
  email: string;
  phone: string;
  location: string;
  program_interest: string;
  stage: 'New' | 'Contacted' | 'Interested' | 'Applied' | 'Enrolled';
  gpa: string;
  intake_term: string;
  is_demo: number;
  created_at: string;
}

export interface KnowledgeSource {
  id: string;
  institution_id: string;
  title: string;
  category: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  page_count: number;
  chunk_count: number;
  status: 'Indexed' | 'Processing' | 'Failed';
  uploaded_by: string;
  accuracy_score: number;
  extracted_text?: string;
  error_message?: string;
  is_demo: number;
  created_at: string;
  updated_at: string;
}

export interface DocumentChunk {
  id: string;
  chunk_index: number;
  page_number: number;
  content: string;
  token_estimate: number;
}

export interface Citation {
  id?: string;
  sourceId?: string;
  source_id?: string;
  chunkId?: string;
  chunk_id?: string;
  sourceTitle?: string;
  source_title?: string;
  pageNumber?: number;
  page_number?: number;
  relevanceScore?: number;
  relevance_score?: number;
  excerpt: string;
}

export interface Conversation {
  id: string;
  title: string;
  channel: string;
  student_name?: string;
  student_email?: string;
  status: 'Active' | 'Archived';
  escalated: number;
  last_message?: string;
  updated_at: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  helpful?: number | null;
  citations?: Citation[];
  modelUsed?: string;
  ttftMs?: number;
  latencyMs?: number;
  created_at: string;
}

export interface Workflow {
  id: string;
  name: string;
  description: string;
  trigger_type: string;
  condition_expr: string;
  action_type: string;
  prompt_instructions: string;
  output_mapping: string;
  status: 'Active' | 'Paused';
  run_count: number;
  last_run_at: string | null;
}

export interface WorkflowExecution {
  id: string;
  workflow_id: string;
  workflow_name: string;
  trigger_event: string;
  status: string;
  duration_ms: number;
  output_summary: string;
  executed_at: string;
}

export interface TeamMember {
  id: string;
  email: string;
  full_name: string;
  role_name: string;
  department: string;
  status: 'Active' | 'Pending' | 'Suspended';
  last_active_at: string;
}

export interface RoleDefinition {
  id: string;
  name: string;
  description: string;
  permissions: string[];
}

export interface AuditLog {
  id: string;
  actor_name: string;
  action: string;
  target: string;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  description: string;
  category: string;
  is_read: number;
  created_at: string;
}
