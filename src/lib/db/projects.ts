import { getDb, newId, nowIso, logAudit, type SqlParam } from "./sqlite";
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

export async function generateUniqueSlug(title: string): Promise<string> {
  const db = await getDb();
  const base = slugify(title) || "research-project";
  let candidate = base;
  let suffix = 1;
  while (await db.queryOne("SELECT id FROM projects WHERE slug = ?", candidate)) {
    suffix += 1;
    candidate = `${base}-${suffix}`;
  }
  return candidate;
}

export async function getFullProject(
  projectId: string,
  workspaceId?: string
): Promise<FullProjectData | null> {
  const db = await getDb();

  // Round 1: fetch project + top-level project-scoped tables in parallel (5 -> 1 round-trip)
  const [pRow, initialSettingsRow, objRows, dimRows, initialFormRow] =
    await Promise.all([
      workspaceId
        ? db.queryOne(
            "SELECT * FROM projects WHERE id = ? AND workspace_id = ?",
            projectId,
            workspaceId
          )
        : db.queryOne("SELECT * FROM projects WHERE id = ?", projectId),
      db.queryOne(
        "SELECT * FROM project_settings WHERE project_id = ?",
        projectId
      ),
      db.queryAll(
        "SELECT * FROM research_objectives WHERE project_id = ? ORDER BY order_index ASC, created_at ASC",
        projectId
      ),
      db.queryAll(
        "SELECT * FROM research_dimensions WHERE project_id = ? ORDER BY order_index ASC, created_at ASC",
        projectId
      ),
      db.queryOne("SELECT * FROM forms WHERE project_id = ?", projectId),
    ]);

  if (!pRow) return null;

  const project = mapProjectRow(pRow);

  let sRow = initialSettingsRow;
  if (!sRow) {
    const sId = newId();
    const ts = nowIso();
    await db.execute(
      `INSERT INTO project_settings (id, project_id, updated_at) VALUES (?, ?, ?)`,
      sId,
      projectId,
      ts
    );
    sRow = (await db.queryOne(
      "SELECT * FROM project_settings WHERE project_id = ?",
      projectId
    ))!;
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

  const objectives = objRows.map((o) => ({
    id: String(o.id),
    project_id: String(o.project_id),
    title: String(o.title),
    description: String(o.description ?? ""),
    order_index: Number(o.order_index),
    created_at: String(o.created_at),
  }));

  const dimensions = dimRows.map((d) => ({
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

  let formRow = initialFormRow;
  if (!formRow) {
    const fId = newId();
    const secId = newId();
    const ts = nowIso();
    await db.batch([
      {
        sql: `INSERT INTO forms (id, project_id, title, description, version, updated_at) VALUES (?, ?, ?, ?, 1, ?)`,
        params: [fId, projectId, project.title, project.description, ts],
      },
      {
        sql: `INSERT INTO form_sections (id, form_id, title, description, order_index, has_page_break) VALUES (?, ?, 'Section 1', '', 0, 0)`,
        params: [secId, fId],
      },
    ]);
    formRow = (await db.queryOne(
      "SELECT * FROM forms WHERE project_id = ?",
      projectId
    ))!;
  }

  const form: FormRecord = {
    id: String(formRow.id),
    project_id: String(formRow.project_id),
    title: String(formRow.title),
    description: String(formRow.description ?? ""),
    version: Number(formRow.version ?? 1),
    updated_at: String(formRow.updated_at),
  };

  // Round 2: fetch all form-scoped tables in parallel (4 -> 1 round-trip)
  const [secRows, qRows, optRows, ruleRows] = await Promise.all([
    db.queryAll(
      "SELECT * FROM form_sections WHERE form_id = ? ORDER BY order_index ASC",
      form.id
    ),
    db.queryAll(
      "SELECT * FROM questions WHERE form_id = ? ORDER BY order_index ASC",
      form.id
    ),
    db.queryAll(
      `SELECT qo.* FROM question_options qo
       JOIN questions q ON q.id = qo.question_id
       WHERE q.form_id = ?
       ORDER BY qo.order_index ASC`,
      form.id
    ),
    db.queryAll("SELECT * FROM conditional_rules WHERE form_id = ?", form.id),
  ]);

  const sections: FormSection[] = secRows.map((s) => ({
    id: String(s.id),
    form_id: String(s.form_id),
    title: String(s.title),
    description: String(s.description ?? ""),
    order_index: Number(s.order_index),
    has_page_break: Boolean(s.has_page_break),
  }));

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

  const conditionalRules: ConditionalRule[] = ruleRows.map((r) => ({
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

export async function getFullProjectBySlug(
  slug: string
): Promise<FullProjectData | null> {
  const db = await getDb();
  const row = await db.queryOne<{ id: string }>(
    "SELECT id FROM projects WHERE slug = ?",
    slug
  );
  if (!row) return null;
  return getFullProject(row.id);
}

export async function createProjectRecord(params: {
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
}): Promise<FullProjectData> {
  const db = await getDb();
  const ts = nowIso();
  const projectId = newId();
  const formId = newId();
  const slug = await generateUniqueSlug(params.title);

  const mode = params.collectionMode ?? "form_only";
  const defaultIface =
    params.defaultInterface ??
    (mode === "conversational_only" ? "conversational" : "form");

  const stmts: Array<{ sql: string; params: SqlParam[] }> = [];
  const push = (sql: string, ...p: SqlParam[]) => stmts.push({ sql, params: p });

  push(
    `INSERT INTO projects (
      id, workspace_id, created_by, title, description, slug, folder_name, status,
      collection_mode, default_interface, is_demo, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, 0, ?, ?)`,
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

  push(
    `INSERT INTO project_settings (
      id, project_id, target_respondent_group, conversation_tone, updated_at
    ) VALUES (?, ?, ?, ?, ?)`,
    newId(),
    projectId,
    params.targetRespondentGroup ?? "",
    params.conversationTone ?? "neutral_academic",
    ts
  );

  (params.objectives ?? []).forEach((obj, idx) => {
    push(
      `INSERT INTO research_objectives (id, project_id, title, description, order_index, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      newId(),
      projectId,
      obj.title,
      obj.description ?? "",
      idx,
      ts
    );
  });

  (params.dimensions ?? []).forEach((dim, idx) => {
    push(
      `INSERT INTO research_dimensions (id, project_id, name, description, priority, exploration_prompts_json, order_index, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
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

  push(
    `INSERT INTO forms (id, project_id, title, description, version, updated_at)
     VALUES (?, ?, ?, ?, 1, ?)`,
    formId,
    projectId,
    params.title,
    params.description ?? "",
    ts
  );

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
    push(
      `INSERT INTO form_sections (id, form_id, title, description, order_index, has_page_break)
       VALUES (?, ?, ?, ?, ?, ?)`,
      sectionId,
      formId,
      sec.title,
      sec.description ?? "",
      sIdx,
      sec.has_page_break ? 1 : 0
    );

    (sec.questions ?? []).forEach((q, qIdx) => {
      const qId = newId();
      push(
        `INSERT INTO questions (id, form_id, section_id, type, title, description, placeholder, required, order_index, validation_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        push(
          `INSERT INTO question_options (id, question_id, label, value, order_index)
           VALUES (?, ?, ?, ?, ?)`,
          newId(),
          qId,
          opt,
          opt,
          oIdx
        );
      });
    });
  });

  await db.batch(stmts);

  await logAudit({
    workspaceId: params.workspaceId,
    userId: params.userId,
    action: "project.created",
    entityType: "project",
    entityId: projectId,
    metadata: { title: params.title, mode },
  });

  return (await getFullProject(projectId, params.workspaceId))!;
}
