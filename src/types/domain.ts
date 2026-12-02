export type CollectionMode = "form_only" | "conversational_only" | "both";
export type DefaultInterface = "form" | "conversational";
export type ProjectStatus = "draft" | "published" | "closed" | "archived";

export type QuestionType =
  | "short_text"
  | "long_text"
  | "single_choice"
  | "multiple_choice"
  | "dropdown"
  | "number"
  | "email"
  | "phone"
  | "date"
  | "time"
  | "rating"
  | "linear_scale"
  | "yes_no"
  | "file_upload"
  | "statement";

export type ConditionalOperator =
  | "equals"
  | "not_equals"
  | "contains"
  | "greater_than"
  | "less_than"
  | "is_answered";

export type ConditionalAction =
  | "show_question"
  | "hide_question"
  | "skip_to_section";

export type ProvenanceType =
  | "explicit_report"
  | "clarified_detail"
  | "potential_interpretation"
  | "contradiction"
  | "uncertainty";

export type CanonicalInsightCategory =
  | "explicit_statement"
  | "clarified_statement"
  | "observed_pattern"
  | "ai_interpretation"
  | "unverified_hypothesis";

export type InsightCategory =
  | CanonicalInsightCategory
  /** @deprecated Legacy alias normalized to explicit_statement */
  | "reported_finding";

export function normalizeInsightCategory(raw: string): CanonicalInsightCategory {
  switch (raw) {
    case "clarified_statement":
      return "clarified_statement";
    case "observed_pattern":
      return "observed_pattern";
    case "ai_interpretation":
      return "ai_interpretation";
    case "unverified_hypothesis":
      return "unverified_hypothesis";
    case "explicit_statement":
    case "reported_finding":
    default:
      return "explicit_statement";
  }
}

export type CoverageLevel = "not_explored" | "low" | "medium" | "high";

export interface User {
  id: string;
  email: string;
  name: string;
  handle: string;
  avatar_url: string | null;
  bio: string;
  affiliation: string;
  research_interests: string;
  intended_use: string | null;
  is_public: boolean;
  onboarding_completed: boolean;
  created_at: string;
  updated_at: string;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  description: string;
  is_public: boolean;
  owner_id: string;
  role?: "owner" | "admin" | "researcher" | "analyst" | "viewer";
  project_count?: number;
  member_count?: number;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceMember {
  id: string;
  workspace_id: string;
  user_id: string;
  role: "owner" | "admin" | "researcher" | "analyst" | "viewer";
  user_name?: string;
  user_email?: string;
  user_handle?: string;
  user_affiliation?: string;
  created_at: string;
}

export interface Project {
  id: string;
  workspace_id: string;
  created_by: string;
  title: string;
  description: string;
  slug: string;
  folder_name: string | null;
  status: ProjectStatus;
  collection_mode: CollectionMode;
  default_interface: DefaultInterface;
  cover_image_url: string | null;
  is_demo: boolean;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  response_count?: number;
  completion_rate?: number;
}

export interface ProjectSettings {
  id: string;
  project_id: string;
  confirmation_message: string;
  consent_required: boolean;
  consent_text: string;
  ai_disclosure_text: string;
  allow_anonymous: boolean;
  require_auth: boolean;
  access_code: string | null;
  deadline: string | null;
  response_limit: number | null;
  retention_days: number;
  target_respondent_group: string;
  conversation_tone: "neutral_academic" | "warm_empathetic" | "concise_direct" | "exploratory";
  max_turns: number;
  completion_criteria: string;
  updated_at: string;
}

export interface ResearchObjective {
  id: string;
  project_id: string;
  title: string;
  description: string;
  order_index: number;
  created_at: string;
}

export interface ResearchDimension {
  id: string;
  project_id: string;
  name: string;
  description: string;
  priority: "required" | "optional" | "exploratory";
  exploration_prompts: string[];
  order_index: number;
  created_at: string;
}

export interface FormRecord {
  id: string;
  project_id: string;
  title: string;
  description: string;
  version: number;
  updated_at: string;
}

export interface FormSection {
  id: string;
  form_id: string;
  title: string;
  description: string;
  order_index: number;
  has_page_break: boolean;
}

export interface QuestionOption {
  id: string;
  question_id: string;
  label: string;
  value: string;
  order_index: number;
}

export interface QuestionValidation {
  min?: number | null;
  max?: number | null;
  minLength?: number | null;
  maxLength?: number | null;
  pattern?: string | null;
  scaleMin?: number;
  scaleMax?: number;
  scaleMinLabel?: string;
  scaleMaxLabel?: string;
  ratingMax?: number;
  allowedFileTypes?: string[];
  maxFileSizeMb?: number;
}

export interface Question {
  id: string;
  form_id: string;
  section_id: string;
  type: QuestionType;
  title: string;
  description: string;
  placeholder: string;
  required: boolean;
  order_index: number;
  validation: QuestionValidation;
  dimension_id: string | null;
  options: QuestionOption[];
}

export interface ConditionalRule {
  id: string;
  form_id: string;
  source_question_id: string;
  operator: ConditionalOperator;
  value: string;
  action: ConditionalAction;
  target_id: string;
}

export interface Respondent {
  id: string;
  workspace_id: string;
  anonymous_code: string;
  display_name: string | null;
  email: string | null;
  is_anonymous: boolean;
  demographics: Record<string, string>;
  consent_given: boolean;
  consent_timestamp: string | null;
  created_at: string;
  submission_count?: number;
  last_submission_at?: string | null;
}

export type InterviewLifecycleState =
  | "initializing"
  | "active"
  | "awaiting_response"
  | "evaluating_response"
  | "completing"
  | "completed"
  | "interrupted"
  | "expired";

export interface CollectionSession {
  id: string;
  project_id: string;
  workspace_id: string;
  respondent_id: string;
  session_token: string;
  mode: DefaultInterface;
  status: InterviewLifecycleState | "abandoned";
  turn_count: number;
  respondent_turn_count?: number;
  ai_turn_count?: number;
  coverage: Record<string, CoverageLevel>;
  started_at: string;
  last_active_at: string;
  completed_at: string | null;
}

export interface Submission {
  id: string;
  project_id: string;
  workspace_id: string;
  respondent_id: string;
  session_id: string | null;
  collection_mode: DefaultInterface;
  status: "completed" | "partial";
  processing_status: "pending" | "processing" | "processed" | "failed";
  duration_seconds: number | null;
  summary: string | null;
  categories: string[];
  is_demo: boolean;
  submitted_at: string;
  respondent_code?: string;
  respondent_name?: string | null;
  project_title?: string;
}

export interface SubmissionAnswer {
  id: string;
  submission_id: string;
  question_id: string;
  question_title?: string;
  question_type?: QuestionType;
  raw_value: string;
  parsed_value: unknown;
  created_at: string;
}

export interface ConversationMessage {
  id: string;
  session_id: string;
  submission_id: string | null;
  role: "assistant" | "respondent" | "system";
  content: string;
  dimension_id: string | null;
  is_clarification: boolean;
  created_at: string;
}

export interface SessionContextItem {
  id: string;
  session_id: string;
  submission_id: string | null;
  category:
    | "reported_experience"
    | "expressed_attitude"
    | "motivation"
    | "behavioural_pattern"
    | "challenge"
    | "preference"
    | "circumstance"
    | "contradiction"
    | "uncertainty"
    | "potential_interpretation";
  description: string;
  evidence_message_id: string | null;
  evidence_quote: string;
  provenance_type: ProvenanceType;
  confidence: "high" | "medium" | "low" | "exploratory";
  dimension_id: string | null;
  created_at: string;
}

export interface ExtractedFinding {
  id: string;
  submission_id: string;
  project_id: string;
  workspace_id: string;
  finding_type: "fact" | "challenge" | "attitude" | "behaviour" | "contradiction" | "gap";
  content: string;
  normalized_category: string;
  evidence_quote: string;
  source_type: "form_answer" | "conversation_message";
  source_ref_id: string | null;
  dimension_id: string | null;
  confidence: "high" | "medium" | "low";
  created_at: string;
}

export interface ThemeEvidence {
  id: string;
  theme_id: string;
  submission_id: string;
  finding_id: string | null;
  quote: string;
  respondent_code: string;
  created_at: string;
}

export interface Theme {
  id: string;
  project_id: string;
  workspace_id: string;
  name: string;
  description: string;
  dimension_id: string | null;
  dimension_name?: string | null;
  is_excluded: boolean;
  merged_into_id: string | null;
  frequency_count: number;
  respondent_percentage: number;
  evidence: ThemeEvidence[];
  created_at: string;
  updated_at: string;
}

export interface InsightEvidenceRef {
  submission_id: string;
  respondent_code: string;
  quote: string;
  source_type: "form_answer" | "conversation_message";
}

export interface AiInsight {
  id: string;
  project_id: string;
  workspace_id: string;
  category: InsightCategory;
  title: string;
  description: string;
  confidence_level: "high" | "medium" | "low" | "exploratory";
  confidence_explanation: string;
  evidence_refs: InsightEvidenceRef[];
  is_verified: boolean;
  created_at: string;
}

export interface ReportSection {
  key: string;
  title: string;
  content: string;
}

export interface ResearchReport {
  id: string;
  project_id: string;
  workspace_id: string;
  project_title?: string;
  title: string;
  status: "draft" | "final";
  sections: ReportSection[];
  generated_by: "ai" | "simulated_ai" | "manual";
  version: number;
  created_at: string;
  updated_at: string;
}

export interface AssistantActionProposal {
  action_type:
    | "create_project"
    | "add_questions"
    | "update_collection_mode"
    | "update_research_config"
    | "generate_report";
  summary: string;
  payload: Record<string, unknown>;
}

export interface AssistantConversation {
  id: string;
  workspace_id: string;
  project_id: string | null;
  project_title?: string | null;
  user_id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface AssistantMessage {
  id: string;
  conversation_id: string;
  role: "user" | "assistant";
  content: string;
  proposed_action: AssistantActionProposal | null;
  action_status: "none" | "pending" | "applied" | "dismissed";
  created_at: string;
}

export interface AuditLog {
  id: string;
  workspace_id: string;
  user_id: string | null;
  user_name?: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}
