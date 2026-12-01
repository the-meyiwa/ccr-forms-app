import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const DB_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DB_DIR, "ccr-forms.db");

declare global {
  var __ccrDbInstance: DatabaseSync | undefined;
  var __ccrDbSeeded: boolean | undefined;
}

export function newId(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

function runMigrations(db: DatabaseSync) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      avatar_url TEXT,
      intended_use TEXT,
      onboarding_completed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auth_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT UNIQUE NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token TEXT UNIQUE NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workspace_members (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (workspace_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      slug TEXT UNIQUE NOT NULL,
      folder_name TEXT,
      status TEXT NOT NULL DEFAULT 'draft',
      collection_mode TEXT NOT NULL DEFAULT 'form_only',
      default_interface TEXT NOT NULL DEFAULT 'form',
      cover_image_url TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      published_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS project_settings (
      id TEXT PRIMARY KEY,
      project_id TEXT UNIQUE NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      confirmation_message TEXT NOT NULL DEFAULT 'Thank you for your response. Your input has been securely recorded.',
      consent_required INTEGER NOT NULL DEFAULT 1,
      consent_text TEXT NOT NULL DEFAULT 'I agree to participate in this study and understand my responses will be analyzed for research purposes.',
      ai_disclosure_text TEXT NOT NULL DEFAULT 'This conversational session is conducted by an AI interviewer. Your responses may be analyzed with AI assistance to identify research themes.',
      allow_anonymous INTEGER NOT NULL DEFAULT 1,
      require_auth INTEGER NOT NULL DEFAULT 0,
      access_code TEXT,
      deadline TEXT,
      response_limit INTEGER,
      retention_days INTEGER NOT NULL DEFAULT 365,
      target_respondent_group TEXT NOT NULL DEFAULT '',
      conversation_tone TEXT NOT NULL DEFAULT 'neutral_academic',
      max_turns INTEGER NOT NULL DEFAULT 8,
      completion_criteria TEXT NOT NULL DEFAULT 'Conclude politely once required dimensions are adequately explored or the turn limit is reached.',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS research_objectives (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      order_index INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS research_dimensions (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      priority TEXT NOT NULL DEFAULT 'required',
      exploration_prompts_json TEXT NOT NULL DEFAULT '[]',
      order_index INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS forms (
      id TEXT PRIMARY KEY,
      project_id TEXT UNIQUE NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS form_sections (
      id TEXT PRIMARY KEY,
      form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      order_index INTEGER NOT NULL DEFAULT 0,
      has_page_break INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS questions (
      id TEXT PRIMARY KEY,
      form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
      section_id TEXT NOT NULL REFERENCES form_sections(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      placeholder TEXT NOT NULL DEFAULT '',
      required INTEGER NOT NULL DEFAULT 0,
      order_index INTEGER NOT NULL DEFAULT 0,
      validation_json TEXT NOT NULL DEFAULT '{}',
      dimension_id TEXT REFERENCES research_dimensions(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS question_options (
      id TEXT PRIMARY KEY,
      question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      value TEXT NOT NULL,
      order_index INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS conditional_rules (
      id TEXT PRIMARY KEY,
      form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
      source_question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      operator TEXT NOT NULL,
      value TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      target_id TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS respondents (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      anonymous_code TEXT NOT NULL,
      display_name TEXT,
      email TEXT,
      is_anonymous INTEGER NOT NULL DEFAULT 1,
      demographics_json TEXT NOT NULL DEFAULT '{}',
      consent_given INTEGER NOT NULL DEFAULT 0,
      consent_timestamp TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS collection_sessions (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      respondent_id TEXT NOT NULL REFERENCES respondents(id) ON DELETE CASCADE,
      session_token TEXT UNIQUE NOT NULL,
      mode TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      turn_count INTEGER NOT NULL DEFAULT 0,
      coverage_json TEXT NOT NULL DEFAULT '{}',
      started_at TEXT NOT NULL,
      last_active_at TEXT NOT NULL,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS submissions (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      respondent_id TEXT NOT NULL REFERENCES respondents(id) ON DELETE CASCADE,
      session_id TEXT REFERENCES collection_sessions(id) ON DELETE SET NULL,
      collection_mode TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'completed',
      processing_status TEXT NOT NULL DEFAULT 'pending',
      duration_seconds INTEGER,
      summary TEXT,
      categories_json TEXT NOT NULL DEFAULT '[]',
      is_demo INTEGER NOT NULL DEFAULT 0,
      submitted_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS submission_answers (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
      question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      raw_value TEXT NOT NULL DEFAULT '',
      parsed_value_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversation_messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES collection_sessions(id) ON DELETE CASCADE,
      submission_id TEXT REFERENCES submissions(id) ON DELETE SET NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      dimension_id TEXT REFERENCES research_dimensions(id) ON DELETE SET NULL,
      is_clarification INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS session_context (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES collection_sessions(id) ON DELETE CASCADE,
      submission_id TEXT REFERENCES submissions(id) ON DELETE SET NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      evidence_message_id TEXT REFERENCES conversation_messages(id) ON DELETE SET NULL,
      evidence_quote TEXT NOT NULL DEFAULT '',
      provenance_type TEXT NOT NULL,
      confidence TEXT NOT NULL DEFAULT 'medium',
      dimension_id TEXT REFERENCES research_dimensions(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS extracted_findings (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      finding_type TEXT NOT NULL,
      content TEXT NOT NULL,
      normalized_category TEXT NOT NULL DEFAULT 'General',
      evidence_quote TEXT NOT NULL DEFAULT '',
      source_type TEXT NOT NULL,
      source_ref_id TEXT,
      dimension_id TEXT REFERENCES research_dimensions(id) ON DELETE SET NULL,
      confidence TEXT NOT NULL DEFAULT 'high',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS themes (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      dimension_id TEXT REFERENCES research_dimensions(id) ON DELETE SET NULL,
      is_excluded INTEGER NOT NULL DEFAULT 0,
      merged_into_id TEXT REFERENCES themes(id) ON DELETE SET NULL,
      frequency_count INTEGER NOT NULL DEFAULT 0,
      respondent_percentage REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS theme_evidence (
      id TEXT PRIMARY KEY,
      theme_id TEXT NOT NULL REFERENCES themes(id) ON DELETE CASCADE,
      submission_id TEXT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
      finding_id TEXT REFERENCES extracted_findings(id) ON DELETE SET NULL,
      quote TEXT NOT NULL,
      respondent_code TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_insights (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      confidence_level TEXT NOT NULL,
      confidence_explanation TEXT NOT NULL DEFAULT '',
      evidence_refs_json TEXT NOT NULL DEFAULT '[]',
      is_verified INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      sections_json TEXT NOT NULL DEFAULT '[]',
      generated_by TEXT NOT NULL DEFAULT 'ai',
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS assistant_conversations (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT 'New Research Conversation',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS assistant_messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES assistant_conversations(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      proposed_action_json TEXT,
      action_status TEXT NOT NULL DEFAULT 'none',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS uploaded_files (
      id TEXT PRIMARY KEY,
      project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
      original_name TEXT NOT NULL,
      stored_path TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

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
  `);
}

export function getDb(): DatabaseSync {
  if (!globalThis.__ccrDbInstance) {
    if (!fs.existsSync(DB_DIR)) {
      fs.mkdirSync(DB_DIR, { recursive: true });
    }
    const db = new DatabaseSync(DB_PATH);
    runMigrations(db);
    globalThis.__ccrDbInstance = db;
  }
  return globalThis.__ccrDbInstance;
}

export function logAudit(params: {
  workspaceId: string;
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  const db = getDb();
  db.prepare(
    `INSERT INTO audit_logs (id, workspace_id, user_id, action, entity_type, entity_id, metadata_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    newId(),
    params.workspaceId,
    params.userId ?? null,
    params.action,
    params.entityType,
    params.entityId ?? null,
    JSON.stringify(params.metadata ?? {}),
    nowIso()
  );
}
