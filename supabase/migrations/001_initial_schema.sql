-- CCR Forms — Initial Relational Schema for PostgreSQL / Supabase
-- Normalized 26-entity schema with UUID primary keys, foreign keys, indexes, and Row Level Security.
-- Original respondent data (submission_answers, conversation_messages) is strictly separated from
-- AI-generated analytical records (session_context, extracted_findings, themes, ai_insights, reports).

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Users
CREATE TABLE IF NOT EXISTS users (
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

-- 2. Workspaces
CREATE TABLE IF NOT EXISTS workspaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Workspace Members
CREATE TABLE IF NOT EXISTS workspace_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'researcher', 'viewer')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, user_id)
);

-- 4. Projects
CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE SET NULL,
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
CREATE TABLE IF NOT EXISTS project_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID UNIQUE NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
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
CREATE TABLE IF NOT EXISTS research_objectives (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  order_index INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Research Dimensions
CREATE TABLE IF NOT EXISTS research_dimensions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'required' CHECK (priority IN ('required', 'optional', 'exploratory')),
  exploration_prompts JSONB NOT NULL DEFAULT '[]'::jsonb,
  order_index INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Forms
CREATE TABLE IF NOT EXISTS forms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID UNIQUE NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Form Sections
CREATE TABLE IF NOT EXISTS form_sections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id UUID NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  order_index INTEGER NOT NULL DEFAULT 0,
  has_page_break BOOLEAN NOT NULL DEFAULT FALSE
);

-- 10. Questions
CREATE TABLE IF NOT EXISTS questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id UUID NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
  section_id UUID NOT NULL REFERENCES form_sections(id) ON DELETE CASCADE,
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
  dimension_id UUID REFERENCES research_dimensions(id) ON DELETE SET NULL
);

-- 11. Question Options
CREATE TABLE IF NOT EXISTS question_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  value TEXT NOT NULL,
  order_index INTEGER NOT NULL DEFAULT 0
);

-- 12. Conditional Rules
CREATE TABLE IF NOT EXISTS conditional_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id UUID NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
  source_question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  operator TEXT NOT NULL CHECK (operator IN ('equals', 'not_equals', 'contains', 'greater_than', 'less_than', 'is_answered')),
  value TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL CHECK (action IN ('show_question', 'hide_question', 'skip_to_section')),
  target_id UUID NOT NULL
);

-- 13. Respondents
CREATE TABLE IF NOT EXISTS respondents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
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
CREATE TABLE IF NOT EXISTS collection_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  respondent_id UUID NOT NULL REFERENCES respondents(id) ON DELETE CASCADE,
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
CREATE TABLE IF NOT EXISTS submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  respondent_id UUID NOT NULL REFERENCES respondents(id) ON DELETE CASCADE,
  session_id UUID REFERENCES collection_sessions(id) ON DELETE SET NULL,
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
CREATE TABLE IF NOT EXISTS submission_answers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  raw_value TEXT NOT NULL DEFAULT '',
  parsed_value_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. Conversation Messages (Original unmodified interview transcript)
CREATE TABLE IF NOT EXISTS conversation_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES collection_sessions(id) ON DELETE CASCADE,
  submission_id UUID REFERENCES submissions(id) ON DELETE SET NULL,
  role TEXT NOT NULL CHECK (role IN ('assistant', 'respondent', 'system')),
  content TEXT NOT NULL,
  dimension_id UUID REFERENCES research_dimensions(id) ON DELETE SET NULL,
  is_clarification BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. Session Context (Structured evolving AI session state with provenance)
CREATE TABLE IF NOT EXISTS session_context (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES collection_sessions(id) ON DELETE CASCADE,
  submission_id UUID REFERENCES submissions(id) ON DELETE SET NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  evidence_message_id UUID REFERENCES conversation_messages(id) ON DELETE SET NULL,
  evidence_quote TEXT NOT NULL DEFAULT '',
  provenance_type TEXT NOT NULL CHECK (provenance_type IN ('explicit_report', 'clarified_detail', 'potential_interpretation', 'contradiction', 'uncertainty')),
  confidence TEXT NOT NULL DEFAULT 'medium' CHECK (confidence IN ('high', 'medium', 'low', 'exploratory')),
  dimension_id UUID REFERENCES research_dimensions(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 19. Extracted Findings
CREATE TABLE IF NOT EXISTS extracted_findings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  finding_type TEXT NOT NULL CHECK (finding_type IN ('fact', 'challenge', 'attitude', 'behaviour', 'contradiction', 'gap')),
  content TEXT NOT NULL,
  normalized_category TEXT NOT NULL DEFAULT 'General',
  evidence_quote TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL CHECK (source_type IN ('form_answer', 'conversation_message')),
  source_ref_id UUID,
  dimension_id UUID REFERENCES research_dimensions(id) ON DELETE SET NULL,
  confidence TEXT NOT NULL DEFAULT 'high' CHECK (confidence IN ('high', 'medium', 'low')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 20. Themes
CREATE TABLE IF NOT EXISTS themes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  dimension_id UUID REFERENCES research_dimensions(id) ON DELETE SET NULL,
  is_excluded BOOLEAN NOT NULL DEFAULT FALSE,
  merged_into_id UUID REFERENCES themes(id) ON DELETE SET NULL,
  frequency_count INTEGER NOT NULL DEFAULT 0,
  respondent_percentage REAL NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 21. Theme Evidence
CREATE TABLE IF NOT EXISTS theme_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  theme_id UUID NOT NULL REFERENCES themes(id) ON DELETE CASCADE,
  submission_id UUID NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  finding_id UUID REFERENCES extracted_findings(id) ON DELETE SET NULL,
  quote TEXT NOT NULL,
  respondent_code TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 22. AI Insights (Strictly categorized epistemic separation)
CREATE TABLE IF NOT EXISTS ai_insights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('reported_finding', 'observed_pattern', 'ai_interpretation', 'unverified_hypothesis')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  confidence_level TEXT NOT NULL CHECK (confidence_level IN ('high', 'medium', 'low', 'exploratory')),
  confidence_explanation TEXT NOT NULL DEFAULT '',
  evidence_refs_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 23. Reports
CREATE TABLE IF NOT EXISTS reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'final')),
  sections_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  generated_by TEXT NOT NULL DEFAULT 'ai',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 24. Assistant Conversations
CREATE TABLE IF NOT EXISTS assistant_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'New Research Conversation',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 25. Assistant Messages
CREATE TABLE IF NOT EXISTS assistant_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES assistant_conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  proposed_action_json JSONB,
  action_status TEXT NOT NULL DEFAULT 'none' CHECK (action_status IN ('none', 'pending', 'applied', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 26. Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for fast workspace-scoped and analytical queries
CREATE INDEX IF NOT EXISTS idx_workspace_members_user ON workspace_members(user_id);
CREATE INDEX IF NOT EXISTS idx_projects_workspace ON projects(workspace_id);
CREATE INDEX IF NOT EXISTS idx_projects_slug ON projects(slug);
CREATE INDEX IF NOT EXISTS idx_questions_form ON questions(form_id, section_id, order_index);
CREATE INDEX IF NOT EXISTS idx_submissions_project ON submissions(project_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_workspace ON submissions(workspace_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_submission_answers_sub ON submission_answers(submission_id);
CREATE INDEX IF NOT EXISTS idx_conv_messages_session ON conversation_messages(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_session_context_session ON session_context(session_id);
CREATE INDEX IF NOT EXISTS idx_extracted_findings_project ON extracted_findings(project_id);
CREATE INDEX IF NOT EXISTS idx_themes_project ON themes(project_id);
CREATE INDEX IF NOT EXISTS idx_ai_insights_project ON ai_insights(project_id, category);
CREATE INDEX IF NOT EXISTS idx_reports_project ON reports(project_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_workspace ON audit_logs(workspace_id, created_at DESC);

-- Row Level Security (Supabase PostgreSQL)
ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE research_objectives ENABLE ROW LEVEL SECURITY;
ALTER TABLE research_dimensions ENABLE ROW LEVEL SECURITY;
ALTER TABLE forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE form_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE question_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE conditional_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE respondents ENABLE ROW LEVEL SECURITY;
ALTER TABLE collection_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversation_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_context ENABLE ROW LEVEL SECURITY;
ALTER TABLE extracted_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE themes ENABLE ROW LEVEL SECURITY;
ALTER TABLE theme_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_insights ENABLE ROW LEVEL SECURITY;
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Workspace membership helper function for RLS
CREATE OR REPLACE FUNCTION is_workspace_member(ws_id UUID)
RETURNS BOOLEAN LANGUAGE SQL SECURITY DEFINER AS $$
  SELECT EXISTS (
    SELECT 1 FROM workspace_members
    WHERE workspace_id = ws_id AND user_id = auth.uid()
  );
$$;

CREATE POLICY workspace_member_select_projects ON projects
  FOR ALL USING (is_workspace_member(workspace_id));

CREATE POLICY workspace_member_select_submissions ON submissions
  FOR ALL USING (is_workspace_member(workspace_id));

CREATE POLICY workspace_member_select_respondents ON respondents
  FOR ALL USING (is_workspace_member(workspace_id));

CREATE POLICY workspace_member_select_findings ON extracted_findings
  FOR ALL USING (is_workspace_member(workspace_id));

CREATE POLICY workspace_member_select_themes ON themes
  FOR ALL USING (is_workspace_member(workspace_id));

CREATE POLICY workspace_member_select_insights ON ai_insights
  FOR ALL USING (is_workspace_member(workspace_id));

CREATE POLICY workspace_member_select_reports ON reports
  FOR ALL USING (is_workspace_member(workspace_id));

CREATE POLICY workspace_member_select_assistant ON assistant_conversations
  FOR ALL USING (is_workspace_member(workspace_id));

CREATE POLICY workspace_member_select_audit ON audit_logs
  FOR ALL USING (is_workspace_member(workspace_id));
