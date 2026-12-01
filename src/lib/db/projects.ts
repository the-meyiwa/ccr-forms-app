import { getDb, newId, nowIso, logAudit } from "./sqlite";
import { ensureSeeded } from "./seed";
import { safeJsonParse, slugify } from "@/lib/utils";
import type {
  CollectionMode,
  ConditionalRule,
  DefaultInterface,
  FormRecord,
  FormSection,
  Project,
  ProjectSettings,
  Question,
  QuestionOption,
  QuestionValidation,
  ResearchDimension,
  ResearchObjective,
} from "@/types/domain";

export interface FullProjectData {
  project: Project;
  settings: ProjectSettings;
  objectives: ResearchObjective[];
  dimensions: ResearchDimension[];
  form: FormRecord;
  sections: FormSection[];
  questions: Question[];
  conditionalRules: ConditionalRule[];
}

export function mapProjectRow(row: Record<string, unknown>): Project {
  return {
    id: String(row.id),
    workspace_id: String(row.workspace_id),
    created_by: String(row.created_by),
    title: String(row.title),
    description: String(row.description ?? ""),
    slug: String(row.slug),
    folder_name: row.folder_name ? String(row.folder_name) : null,
    status: row.status as Project["status"],
    collection_mode: row.collection_mode as CollectionMode,
    default_interface: row.default_interface as DefaultInterface,
    cover_image_url: row.cover_image_url ? String(row.cover_image_url) : null,
    is_demo: Boolean(row.is_demo),
    published_at: row.published_at ? String(row.published_at) : null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    response_count:
      row.response_count !== undefined ? Number(row.response_count) : undefined,
    completion_rate:
      row.completion_rate !== undefined ? Number(row.completion_rate) : undefined,
  };
}

export function generateUniqueSlug(title: string): string {
  const db = getDb();
  const base = slugify(title) || "research-project";
  let candidate = base;
  let suffix = 1;
  while (db.prepare("SELECT id FROM projects WHERE slug = ?").get(candidate)) {
    suffix += 1;
    candidate = `${base}-${suffix}`;
  }
  return candidate;
}

export function getFullProject(
  projectId: string,
  workspaceId?: string
): FullProjectData | null {
  ensureSeeded();
  const db = getDb();

  const pRow = workspaceId
    ? (db
        .prepare("SELECT * FROM projects WHERE id = ? AND workspace_id = ?")
        .get(projectId, workspaceId) as Record<string, unknown> | undefined)
    : (db
        .prepare("SELECT * FROM projects WHERE id = ?")
        .get(projectId) as Record<string, unknown> | undefined);

  if (!pRow) return null;

  const project = mapProjectRow(pRow);

  let sRow = db
    .prepare("SELECT * FROM project_settings WHERE project_id = ?")
    .get(projectId) as Record<string, unknown> | undefined;

  if (!sRow) {
    const sId = newId();
    const ts = nowIso();
    db.prepare(
      `INSERT INTO project_settings (id, project_id, updated_at) VALUES (?, ?, ?)`
    ).run(sId, projectId, ts);
    sRow = db
      .prepare("SELECT * FROM project_settings WHERE project_id = ?")
      .get(projectId) as Record<string, unknown>;
  }

  const settings: ProjectSettings = {
    id: String(sRow.id),
    project_id: String(sRow.project_id),
    confirmation_message: String(sRow.confirmation_message),
    consent_required: Boolean(sRow.consent_required),
    consent_text: String(sRow.consent_text),
    ai_disclosure_text: String(sRow.ai_disclosure_text),
    allow_anonymous: Boolean(sRow.allow_anonymous),
    require_auth: Boolean(sRow.require_auth),
    access_code: sRow.access_code ? String(sRow.access_code) : null,
    deadline: sRow.deadline ? String(sRow.deadline) : null,
    response_limit:
      sRow.response_limit !== null && sRow.response_limit !== undefined
        ? Number(sRow.response_limit)
        : null,
    retention_days: Number(sRow.retention_days ?? 365),
    target_respondent_group: String(sRow.target_respondent_group ?? ""),
    conversation_tone: sRow.conversation_tone as ProjectSettings["conversation_tone"],
    max_turns: Number(sRow.max_turns ?? 8),
    completion_criteria: String(sRow.completion_criteria ?? ""),
    updated_at: String(sRow.updated_at),
  };

  const objectives = (
    db
      .prepare(
        "SELECT * FROM research_objectives WHERE project_id = ? ORDER BY order_index ASC, created_at ASC"
      )
      .all(projectId) as Array<Record<string, unknown>>
  ).map((o) => ({
    id: String(o.id),
    project_id: String(o.project_id),
    title: String(o.title),
    description: String(o.description ?? ""),
    order_index: Number(o.order_index),
    created_at: String(o.created_at),
  }));

  const dimensions = (
    db
      .prepare(
        "SELECT * FROM research_dimensions WHERE project_id = ? ORDER BY order_index ASC, created_at ASC"
      )
      .all(projectId) as Array<Record<string, unknown>>
  ).map((d) => ({
    id: String(d.id),
    project_id: String(d.project_id),
    name: String(d.name),
    description: String(d.description ?? ""),
    priority: d.priority as ResearchDimension["priority"],
    exploration_prompts: safeJsonParse<string[]>(
      String(d.exploration_prompts_json ?? "[]"),
      []
    ),
    order_index: Number(d.order_index),
    created_at: String(d.created_at),
  }));

  let formRow = db
    .prepare("SELECT * FROM forms WHERE project_id = ?")
    .get(projectId) as Record<string, unknown> | undefined;

  if (!formRow) {
    const fId = newId();
    const secId = newId();
    const ts = nowIso();
    db.prepare(
      `INSERT INTO forms (id, project_id, title, description, version, updated_at) VALUES (?, ?, ?, ?, 1, ?)`
    ).run(fId, projectId, project.title, project.description, ts);
    db.prepare(
      `INSERT INTO form_sections (id, form_id, title, description, order_index, has_page_break) VALUES (?, ?, 'Section 1', '', 0, 0)`
    ).run(secId, fId);
    formRow = db
      .prepare("SELECT * FROM forms WHERE project_id = ?")
      .get(projectId) as Record<string, unknown>;
  }

  const form: FormRecord = {
    id: String(formRow.id),
    project_id: String(formRow.project_id),
    title: String(formRow.title),
    description: String(formRow.description ?? ""),
    version: Number(formRow.version ?? 1),
    updated_at: String(formRow.updated_at),
  };

  const sections: FormSection[] = (
    db
      .prepare("SELECT * FROM form_sections WHERE form_id = ? ORDER BY order_index ASC")
      .all(form.id) as Array<Record<string, unknown>>
  ).map((s) => ({
    id: String(s.id),
    form_id: String(s.form_id),
    title: String(s.title),
    description: String(s.description ?? ""),
    order_index: Number(s.order_index),
    has_page_break: Boolean(s.has_page_break),
  }));

  const qRows = db
    .prepare("SELECT * FROM questions WHERE form_id = ? ORDER BY order_index ASC")
    .all(form.id) as Array<Record<string, unknown>>;

  const optRows = db
    .prepare(
      `SELECT qo.* FROM question_options qo
       JOIN questions q ON q.id = qo.question_id
       WHERE q.form_id = ?
       ORDER BY qo.order_index ASC`
    )
    .all(form.id) as Array<Record<string, unknown>>;

  const optsByQ = new Map<string, QuestionOption[]>();
  for (const o of optRows) {
    const qId = String(o.question_id);
    const list = optsByQ.get(qId) ?? [];
    list.push({
      id: String(o.id),
      question_id: qId,
      label: String(o.label),
      value: String(o.value),
      order_index: Number(o.order_index),
    });
    optsByQ.set(qId, list);
  }

  const questions: Question[] = qRows.map((q) => ({
    id: String(q.id),
    form_id: String(q.form_id),
    section_id: String(q.section_id),
    type: q.type as Question["type"],
    title: String(q.title),
    description: String(q.description ?? ""),
    placeholder: String(q.placeholder ?? ""),
    required: Boolean(q.required),
    order_index: Number(q.order_index),
    validation: safeJsonParse<QuestionValidation>(
      String(q.validation_json ?? "{}"),
      {}
    ),
    dimension_id: q.dimension_id ? String(q.dimension_id) : null,
    options: optsByQ.get(String(q.id)) ?? [],
  }));

  const conditionalRules: ConditionalRule[] = (
    db
      .prepare("SELECT * FROM conditional_rules WHERE form_id = ?")
      .all(form.id) as Array<Record<string, unknown>>
  ).map((r) => ({
    id: String(r.id),
    form_id: String(r.form_id),
    source_question_id: String(r.source_question_id),
    operator: r.operator as ConditionalRule["operator"],
    value: String(r.value ?? ""),
    action: r.action as ConditionalRule["action"],
    target_id: String(r.target_id),
  }));

  return {
    project,
    settings,
    objectives,
    dimensions,
    form,
    sections,
    questions,
    conditionalRules,
  };
}

export function getFullProjectBySlug(slug: string): FullProjectData | null {
  ensureSeeded();
  const db = getDb();
  const row = db
    .prepare("SELECT id FROM projects WHERE slug = ?")
    .get(slug) as { id: string } | undefined;
  if (!row) return null;
  return getFullProject(row.id);
}

export function createProjectRecord(params: {
  workspaceId: string;
  userId: string;
  title: string;
  description?: string;
  folderName?: string | null;
  collectionMode?: CollectionMode;
  defaultInterface?: DefaultInterface;
  targetRespondentGroup?: string;
  conversationTone?: ProjectSettings["conversation_tone"];
  objectives?: Array<{ title: string; description?: string }>;
  dimensions?: Array<{
    name: string;
    description?: string;
    priority?: "required" | "optional" | "exploratory";
    exploration_prompts?: string[];
  }>;
  sections?: Array<{
    title: string;
    description?: string;
    has_page_break?: boolean;
    questions?: Array<{
      type: Question["type"];
      title: string;
      description?: string;
      placeholder?: string;
      required?: boolean;
      options?: string[];
      validation?: Record<string, unknown>;
    }>;
  }>;
}): FullProjectData {
  ensureSeeded();
  const db = getDb();
  const ts = nowIso();
  const projectId = newId();
  const formId = newId();
  const slug = generateUniqueSlug(params.title);

  const mode = params.collectionMode ?? "form_only";
  const defaultIface =
    params.defaultInterface ??
    (mode === "conversational_only" ? "conversational" : "form");

  db.prepare(
    `INSERT INTO projects (
      id, workspace_id, created_by, title, description, slug, folder_name, status,
      collection_mode, default_interface, is_demo, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, 0, ?, ?)`
  ).run(
    projectId,
    params.workspaceId,
    params.userId,
    params.title,
    params.description ?? "",
    slug,
    params.folderName ?? null,
    mode,
    defaultIface,
    ts,
    ts
  );

  db.prepare(
    `INSERT INTO project_settings (
      id, project_id, target_respondent_group, conversation_tone, updated_at
    ) VALUES (?, ?, ?, ?, ?)`
  ).run(
    newId(),
    projectId,
    params.targetRespondentGroup ?? "",
    params.conversationTone ?? "neutral_academic",
    ts
  );

  (params.objectives ?? []).forEach((obj, idx) => {
    db.prepare(
      `INSERT INTO research_objectives (id, project_id, title, description, order_index, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(newId(), projectId, obj.title, obj.description ?? "", idx, ts);
  });

  (params.dimensions ?? []).forEach((dim, idx) => {
    db.prepare(
      `INSERT INTO research_dimensions (id, project_id, name, description, priority, exploration_prompts_json, order_index, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      newId(),
      projectId,
      dim.name,
      dim.description ?? "",
      dim.priority ?? "required",
      JSON.stringify(dim.exploration_prompts ?? []),
      idx,
      ts
    );
  });

  db.prepare(
    `INSERT INTO forms (id, project_id, title, description, version, updated_at)
     VALUES (?, ?, ?, ?, 1, ?)`
  ).run(formId, projectId, params.title, params.description ?? "", ts);

  const inputSections =
    params.sections && params.sections.length > 0
      ? params.sections
      : [
          {
            title: "General Questions",
            description: "",
            has_page_break: false,
            questions: [
              {
                type: "short_text" as Question["type"],
                title: "What is your main goal or perspective on this topic?",
                placeholder: "Share a brief response...",
                required: true,
              },
            ],
          },
        ];

  inputSections.forEach((sec, sIdx) => {
    const sectionId = newId();
    db.prepare(
      `INSERT INTO form_sections (id, form_id, title, description, order_index, has_page_break)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      sectionId,
      formId,
      sec.title,
      sec.description ?? "",
      sIdx,
      sec.has_page_break ? 1 : 0
    );

    (sec.questions ?? []).forEach((q, qIdx) => {
      const qId = newId();
      db.prepare(
        `INSERT INTO questions (id, form_id, section_id, type, title, description, placeholder, required, order_index, validation_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        qId,
        formId,
        sectionId,
        q.type,
        q.title,
        q.description ?? "",
        q.placeholder ?? "",
        q.required ? 1 : 0,
        qIdx,
        JSON.stringify(q.validation ?? {})
      );

      (q.options ?? []).forEach((opt, oIdx) => {
        db.prepare(
          `INSERT INTO question_options (id, question_id, label, value, order_index)
           VALUES (?, ?, ?, ?, ?)`
        ).run(newId(), qId, opt, opt, oIdx);
      });
    });
  });

  logAudit({
    workspaceId: params.workspaceId,
    userId: params.userId,
    action: "project.created",
    entityType: "project",
    entityId: projectId,
    metadata: { title: params.title, mode },
  });

  return getFullProject(projectId, params.workspaceId)!;
}
