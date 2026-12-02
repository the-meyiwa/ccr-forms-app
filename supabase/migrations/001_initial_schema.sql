-- CCR Forms — Initial Relational Schema for PostgreSQL / Supabase
-- Normalized 29-table schema (26 core research entities + auth/upload support tables)
-- with UUID primary keys, foreign keys, indexes, and Row Level Security.
-- Original respondent data (submission_answers, conversation_messages) is strictly separated from
-- AI-generated analytical records (session_context, extracted_findings, themes, ai_insights, reports).

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Users
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT,
  name TEXT NOT NULL,
  avatar_url TEXT,
  intended_use TEXT,
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1b. Auth Sessions
CREATE TABLE IF NOT EXISTS public.auth_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1c. Password Resets
CREATE TABLE IF NOT EXISTS public.password_resets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token TEXT UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Workspaces
CREATE TABLE IF NOT EXISTS public.workspaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  owner_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Workspace Members
CREATE TABLE IF NOT EXISTS public.workspace_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'researcher', 'viewer')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, user_id)
);

-- 4. Projects
CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  slug TEXT UNIQUE NOT NULL,
  folder_name TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'closed', 'archived')),
  collection_mode TEXT NOT NULL DEFAULT 'form_only' CHECK (collection_mode IN ('form_only', 'conversational_only', 'both')),
  default_interface TEXT NOT NULL DEFAULT 'form' CHECK (default_interface IN ('form', 'conversational')),
  cover_image_url TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Project Settings
CREATE TABLE IF NOT EXISTS public.project_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID UNIQUE NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  confirmation_message TEXT NOT NULL DEFAULT 'Thank you for your response. Your input has been securely recorded.',
  consent_required BOOLEAN NOT NULL DEFAULT TRUE,
  consent_text TEXT NOT NULL DEFAULT 'I agree to participate in this research study and understand my responses will be analyzed for research purposes.',
  ai_disclosure_text TEXT NOT NULL DEFAULT 'This conversational interview is conducted by an AI interviewer. Your responses may be processed with AI assistance to identify research themes.',
  allow_anonymous BOOLEAN NOT NULL DEFAULT TRUE,
  require_auth BOOLEAN NOT NULL DEFAULT FALSE,
  access_code TEXT,
  deadline TIMESTAMPTZ,
  response_limit INTEGER,
  retention_days INTEGER NOT NULL DEFAULT 365,
  target_respondent_group TEXT NOT NULL DEFAULT '',
  conversation_tone TEXT NOT NULL DEFAULT 'neutral_academic' CHECK (conversation_tone IN ('neutral_academic', 'warm_empathetic', 'concise_direct', 'exploratory')),
  max_turns INTEGER NOT NULL DEFAULT 8,
  completion_criteria TEXT NOT NULL DEFAULT 'Conclude politely once required dimensions are adequately explored or the turn limit is reached.',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Research Objectives
CREATE TABLE IF NOT EXISTS public.research_objectives (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  order_index INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Research Dimensions
CREATE TABLE IF NOT EXISTS public.research_dimensions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'required' CHECK (priority IN ('required', 'optional', 'exploratory')),
  exploration_prompts JSONB NOT NULL DEFAULT '[]'::jsonb,
  order_index INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Forms
CREATE TABLE IF NOT EXISTS public.forms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID UNIQUE NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Form Sections
CREATE TABLE IF NOT EXISTS public.form_sections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id UUID NOT NULL REFERENCES public.forms(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  order_index INTEGER NOT NULL DEFAULT 0,
  has_page_break BOOLEAN NOT NULL DEFAULT FALSE
);

-- 10. Questions
CREATE TABLE IF NOT EXISTS public.questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id UUID NOT NULL REFERENCES public.forms(id) ON DELETE CASCADE,
  section_id UUID NOT NULL REFERENCES public.form_sections(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN (
    'short_text', 'long_text', 'single_choice', 'multiple_choice', 'dropdown',
    'number', 'email', 'phone', 'date', 'time', 'rating', 'linear_scale',
    'yes_no', 'file_upload', 'statement'
  )),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  placeholder TEXT NOT NULL DEFAULT '',
  required BOOLEAN NOT NULL DEFAULT FALSE,
  order_index INTEGER NOT NULL DEFAULT 0,
  validation_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  dimension_id UUID REFERENCES public.research_dimensions(id) ON DELETE SET NULL
);

-- 11. Question Options
CREATE TABLE IF NOT EXISTS public.question_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  value TEXT NOT NULL,
  order_index INTEGER NOT NULL DEFAULT 0
);

-- 12. Conditional Rules
CREATE TABLE IF NOT EXISTS public.conditional_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id UUID NOT NULL REFERENCES public.forms(id) ON DELETE CASCADE,
  source_question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  operator TEXT NOT NULL CHECK (operator IN ('equals', 'not_equals', 'contains', 'greater_than', 'less_than', 'is_answered')),
  value TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL CHECK (action IN ('show_question', 'hide_question', 'skip_to_section')),
  target_id UUID NOT NULL
);

-- 13. Respondents
CREATE TABLE IF NOT EXISTS public.respondents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  anonymous_code TEXT NOT NULL,
  display_name TEXT,
  email TEXT,
  is_anonymous BOOLEAN NOT NULL DEFAULT TRUE,
  demographics_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  consent_given BOOLEAN NOT NULL DEFAULT FALSE,
  consent_timestamp TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. Collection Sessions
CREATE TABLE IF NOT EXISTS public.collection_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  respondent_id UUID NOT NULL REFERENCES public.respondents(id) ON DELETE CASCADE,
  session_token TEXT UNIQUE NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('form', 'conversational')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'abandoned', 'expired')),
  turn_count INTEGER NOT NULL DEFAULT 0,
  coverage_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

-- 15. Submissions (Immutable raw metadata; analytical summary stored cleanly apart from raw answers/messages)
CREATE TABLE IF NOT EXISTS public.submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  respondent_id UUID NOT NULL REFERENCES public.respondents(id) ON DELETE CASCADE,
  session_id UUID REFERENCES public.collection_sessions(id) ON DELETE SET NULL,
  collection_mode TEXT NOT NULL CHECK (collection_mode IN ('form', 'conversational')),
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'partial')),
  processing_status TEXT NOT NULL DEFAULT 'pending' CHECK (processing_status IN ('pending', 'processing', 'processed', 'failed')),
  duration_seconds INTEGER,
  summary TEXT,
  categories_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. Submission Answers (Original unmodified respondent form answers)
CREATE TABLE IF NOT EXISTS public.submission_answers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  raw_value TEXT NOT NULL DEFAULT '',
  parsed_value_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. Conversation Messages (Original unmodified interview transcript)
CREATE TABLE IF NOT EXISTS public.conversation_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.collection_sessions(id) ON DELETE CASCADE,
  submission_id UUID REFERENCES public.submissions(id) ON DELETE SET NULL,
  role TEXT NOT NULL CHECK (role IN ('assistant', 'respondent', 'system')),
  content TEXT NOT NULL,
  dimension_id UUID REFERENCES public.research_dimensions(id) ON DELETE SET NULL,
  is_clarification BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. Session Context (Structured evolving AI session state with provenance)
CREATE TABLE IF NOT EXISTS public.session_context (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.collection_sessions(id) ON DELETE CASCADE,
  submission_id UUID REFERENCES public.submissions(id) ON DELETE SET NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  evidence_message_id UUID REFERENCES public.conversation_messages(id) ON DELETE SET NULL,
  evidence_quote TEXT NOT NULL DEFAULT '',
  provenance_type TEXT NOT NULL CHECK (provenance_type IN ('explicit_report', 'clarified_detail', 'potential_interpretation', 'contradiction', 'uncertainty')),
  confidence TEXT NOT NULL DEFAULT 'medium' CHECK (confidence IN ('high', 'medium', 'low', 'exploratory')),
  dimension_id UUID REFERENCES public.research_dimensions(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 19. Extracted Findings
CREATE TABLE IF NOT EXISTS public.extracted_findings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  finding_type TEXT NOT NULL CHECK (finding_type IN ('fact', 'clarified_detail', 'challenge', 'attitude', 'behaviour', 'contradiction', 'gap')),
  content TEXT NOT NULL,
  normalized_category TEXT NOT NULL DEFAULT 'General',
  evidence_quote TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL CHECK (source_type IN ('form_answer', 'conversation_message')),
  source_ref_id UUID,
  dimension_id UUID REFERENCES public.research_dimensions(id) ON DELETE SET NULL,
  confidence TEXT NOT NULL DEFAULT 'high' CHECK (confidence IN ('high', 'medium', 'low')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 20. Themes
CREATE TABLE IF NOT EXISTS public.themes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  dimension_id UUID REFERENCES public.research_dimensions(id) ON DELETE SET NULL,
  is_excluded BOOLEAN NOT NULL DEFAULT FALSE,
  merged_into_id UUID REFERENCES public.themes(id) ON DELETE SET NULL,
  frequency_count INTEGER NOT NULL DEFAULT 0,
  respondent_percentage REAL NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 21. Theme Evidence
CREATE TABLE IF NOT EXISTS public.theme_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  theme_id UUID NOT NULL REFERENCES public.themes(id) ON DELETE CASCADE,
  submission_id UUID NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
  finding_id UUID REFERENCES public.extracted_findings(id) ON DELETE SET NULL,
  quote TEXT NOT NULL,
  respondent_code TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 22. AI Insights (5-tier epistemic separation + legacy alias)
CREATE TABLE IF NOT EXISTS public.ai_insights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN (
    'explicit_statement', 'clarified_statement', 'observed_pattern',
    'ai_interpretation', 'unverified_hypothesis', 'reported_finding'
  )),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  confidence_level TEXT NOT NULL CHECK (confidence_level IN ('high', 'medium', 'low', 'exploratory')),
  confidence_explanation TEXT NOT NULL DEFAULT '',
  evidence_refs_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 23. Reports
CREATE TABLE IF NOT EXISTS public.reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'final')),
  sections_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  generated_by TEXT NOT NULL DEFAULT 'ai',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 24. Assistant Conversations
CREATE TABLE IF NOT EXISTS public.assistant_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'New Research Conversation',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 25. Assistant Messages
CREATE TABLE IF NOT EXISTS public.assistant_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.assistant_conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  proposed_action_json JSONB,
  action_status TEXT NOT NULL DEFAULT 'none' CHECK (action_status IN ('none', 'pending', 'applied', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 26. Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 27. Uploaded Files
CREATE TABLE IF NOT EXISTS public.uploaded_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  original_name TEXT NOT NULL,
  stored_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for fast workspace-scoped and analytical queries
CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON public.auth_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON public.password_resets(user_id);
CREATE INDEX IF NOT EXISTS idx_workspace_members_user ON public.workspace_members(user_id);
CREATE INDEX IF NOT EXISTS idx_projects_workspace ON public.projects(workspace_id);
CREATE INDEX IF NOT EXISTS idx_projects_slug ON public.projects(slug);
CREATE INDEX IF NOT EXISTS idx_questions_form ON public.questions(form_id, section_id, order_index);
CREATE INDEX IF NOT EXISTS idx_submissions_project ON public.submissions(project_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_workspace ON public.submissions(workspace_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_submission_answers_sub ON public.submission_answers(submission_id);
CREATE INDEX IF NOT EXISTS idx_conv_messages_session ON public.conversation_messages(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_session_context_session ON public.session_context(session_id);
CREATE INDEX IF NOT EXISTS idx_extracted_findings_project ON public.extracted_findings(project_id);
CREATE INDEX IF NOT EXISTS idx_themes_project ON public.themes(project_id);
CREATE INDEX IF NOT EXISTS idx_ai_insights_project ON public.ai_insights(project_id, category);
CREATE INDEX IF NOT EXISTS idx_reports_project ON public.reports(project_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_workspace ON public.audit_logs(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_uploaded_files_project ON public.uploaded_files(project_id);

-- Row Level Security across all 29 tables
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.password_resets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.research_objectives ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.research_dimensions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.form_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conditional_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.respondents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collection_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submission_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.session_context ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.extracted_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.themes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.theme_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_insights ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assistant_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assistant_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.uploaded_files ENABLE ROW LEVEL SECURITY;

-- Workspace membership helper function for RLS (pinned search_path)
CREATE OR REPLACE FUNCTION public.is_workspace_member(ws_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.workspace_members
    WHERE workspace_id = ws_id AND user_id = (SELECT auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION public.is_project_member(p_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects p
    JOIN public.workspace_members wm ON wm.workspace_id = p.workspace_id
    WHERE p.id = p_id AND wm.user_id = (SELECT auth.uid())
  );
$$;

CREATE POLICY users_self_access ON public.users
  FOR ALL TO authenticated USING (id = (SELECT auth.uid()));

CREATE POLICY workspaces_member_access ON public.workspaces
  FOR ALL TO authenticated USING (public.is_workspace_member(id));

CREATE POLICY workspace_members_member_access ON public.workspace_members
  FOR ALL TO authenticated USING (public.is_workspace_member(workspace_id));

CREATE POLICY workspace_member_select_projects ON public.projects
  FOR ALL TO authenticated USING (public.is_workspace_member(workspace_id));

CREATE POLICY project_member_settings ON public.project_settings
  FOR ALL TO authenticated USING (public.is_project_member(project_id));

CREATE POLICY project_member_objectives ON public.research_objectives
  FOR ALL TO authenticated USING (public.is_project_member(project_id));

CREATE POLICY project_member_dimensions ON public.research_dimensions
  FOR ALL TO authenticated USING (public.is_project_member(project_id));

CREATE POLICY project_member_forms ON public.forms
  FOR ALL TO authenticated USING (public.is_project_member(project_id));

CREATE POLICY project_member_form_sections ON public.form_sections
  FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.forms f WHERE f.id = form_id AND public.is_project_member(f.project_id))
  );

CREATE POLICY project_member_questions ON public.questions
  FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.forms f WHERE f.id = form_id AND public.is_project_member(f.project_id))
  );

CREATE POLICY project_member_question_options ON public.question_options
  FOR ALL TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.questions q
      JOIN public.forms f ON f.id = q.form_id
      WHERE q.id = question_id AND public.is_project_member(f.project_id)
    )
  );

CREATE POLICY project_member_conditional_rules ON public.conditional_rules
  FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.forms f WHERE f.id = form_id AND public.is_project_member(f.project_id))
  );

CREATE POLICY workspace_member_select_respondents ON public.respondents
  FOR ALL TO authenticated USING (public.is_workspace_member(workspace_id));

CREATE POLICY workspace_member_select_sessions ON public.collection_sessions
  FOR ALL TO authenticated USING (public.is_workspace_member(workspace_id));

CREATE POLICY workspace_member_select_submissions ON public.submissions
  FOR ALL TO authenticated USING (public.is_workspace_member(workspace_id));

CREATE POLICY workspace_member_submission_answers ON public.submission_answers
  FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.submissions s WHERE s.id = submission_id AND public.is_workspace_member(s.workspace_id))
  );

CREATE POLICY workspace_member_conversation_messages ON public.conversation_messages
  FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.collection_sessions cs WHERE cs.id = session_id AND public.is_workspace_member(cs.workspace_id))
  );

CREATE POLICY workspace_member_session_context ON public.session_context
  FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.collection_sessions cs WHERE cs.id = session_id AND public.is_workspace_member(cs.workspace_id))
  );

CREATE POLICY workspace_member_select_findings ON public.extracted_findings
  FOR ALL TO authenticated USING (public.is_workspace_member(workspace_id));

CREATE POLICY workspace_member_select_themes ON public.themes
  FOR ALL TO authenticated USING (public.is_workspace_member(workspace_id));

CREATE POLICY workspace_member_theme_evidence ON public.theme_evidence
  FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.themes t WHERE t.id = theme_id AND public.is_workspace_member(t.workspace_id))
  );

CREATE POLICY workspace_member_select_insights ON public.ai_insights
  FOR ALL TO authenticated USING (public.is_workspace_member(workspace_id));

CREATE POLICY workspace_member_select_reports ON public.reports
  FOR ALL TO authenticated USING (public.is_workspace_member(workspace_id));

CREATE POLICY workspace_member_select_assistant ON public.assistant_conversations
  FOR ALL TO authenticated USING (public.is_workspace_member(workspace_id));

CREATE POLICY workspace_member_assistant_messages ON public.assistant_messages
  FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM public.assistant_conversations ac WHERE ac.id = conversation_id AND public.is_workspace_member(ac.workspace_id))
  );

CREATE POLICY workspace_member_select_audit ON public.audit_logs
  FOR ALL TO authenticated USING (public.is_workspace_member(workspace_id));

CREATE POLICY project_member_uploaded_files ON public.uploaded_files
  FOR ALL TO authenticated USING (project_id IS NOT NULL AND public.is_project_member(project_id));
