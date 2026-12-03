import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthSession } from "@/lib/auth";
import { getDb, newId, nowIso, logAudit, type SqlParam } from "@/lib/db/sqlite";
import { createProjectRecord, getFullProject } from "@/lib/db/projects";
import { buildServerTimingHeader, recordServerMetric } from "@/lib/server-perf";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const startedAt = performance.now();
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  const dbStart = performance.now();
  const full = await getFullProject(id, session.workspace.id);
  const dbMs = performance.now() - dbStart;
  if (!full) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }
  const totalMs = performance.now() - startedAt;
  recordServerMetric({
    route: "/api/projects/[id]",
    totalMs,
    dbMs,
    queryCount: 9,
    status: 200,
    cacheHit: false,
  });
  return NextResponse.json(full, {
    headers: {
      "Server-Timing": buildServerTimingHeader({ totalMs, dbMs, queryCount: 9 }),
    },
  });
}

const patchProjectSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(3000).optional(),
  folder_name: z.string().max(100).nullable().optional(),
  status: z.enum(["draft", "published", "closed", "archived"]).optional(),
  collection_mode: z.enum(["form_only", "conversational_only", "both"]).optional(),
  default_interface: z.enum(["form", "conversational"]).optional(),
  cover_image_url: z.string().nullable().optional(),
  settings: z
    .object({
      confirmation_message: z.string().optional(),
      consent_required: z.boolean().optional(),
      consent_text: z.string().optional(),
      ai_disclosure_text: z.string().optional(),
      allow_anonymous: z.boolean().optional(),
      require_auth: z.boolean().optional(),
      access_code: z.string().nullable().optional(),
      deadline: z.string().nullable().optional(),
      response_limit: z.number().int().positive().nullable().optional(),
      retention_days: z.number().int().min(7).max(3650).optional(),
      target_respondent_group: z.string().optional(),
      conversation_tone: z
        .enum(["neutral_academic", "warm_empathetic", "concise_direct", "exploratory"])
        .optional(),
      max_turns: z.number().int().min(2).max(25).optional(),
      completion_criteria: z.string().optional(),
    })
    .optional(),
  objectives: z
    .array(
      z.object({
        id: z.string().optional(),
        title: z.string().min(1),
        description: z.string().optional(),
      })
    )
    .optional(),
  dimensions: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string().min(1),
        description: z.string().optional(),
        priority: z.enum(["required", "optional", "exploratory"]).optional(),
        exploration_prompts: z.array(z.string()).optional(),
      })
    )
    .optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role === "viewer") {
    return NextResponse.json(
      { error: "Viewers have read-only access to this workspace." },
      { status: 403 }
    );
  }
  const { id } = await context.params;
  const existing = await getFullProject(id, session.workspace.id);
  if (!existing) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  try {
    const body = await req.json();
    const parsed = patchProjectSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid update payload" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const db = await getDb();
    const ts = nowIso();

    const nextStatus = d.status ?? existing.project.status;
    const publishedAt =
      nextStatus === "published" && !existing.project.published_at
        ? ts
        : existing.project.published_at;

    const nextMode = d.collection_mode ?? existing.project.collection_mode;
    let nextDefault = d.default_interface ?? existing.project.default_interface;
    if (nextMode === "form_only") nextDefault = "form";
    if (nextMode === "conversational_only") nextDefault = "conversational";

    const stmts: Array<{ sql: string; params: SqlParam[] }> = [
      {
        sql: `UPDATE projects
              SET title = ?, description = ?, folder_name = ?, status = ?,
                  collection_mode = ?, default_interface = ?, cover_image_url = ?,
                  published_at = ?, updated_at = ?
              WHERE id = ? AND workspace_id = ?`,
        params: [
          d.title ?? existing.project.title,
          d.description ?? existing.project.description,
          d.folder_name !== undefined ? d.folder_name : existing.project.folder_name,
          nextStatus,
          nextMode,
          nextDefault,
          d.cover_image_url !== undefined
            ? d.cover_image_url
            : existing.project.cover_image_url,
          publishedAt,
          ts,
          id,
          session.workspace.id,
        ],
      },
    ];

    if (d.settings) {
      const s = { ...existing.settings, ...d.settings };
      stmts.push({
        sql: `UPDATE project_settings
              SET confirmation_message = ?, consent_required = ?, consent_text = ?,
                  ai_disclosure_text = ?, allow_anonymous = ?, require_auth = ?,
                  access_code = ?, deadline = ?, response_limit = ?, retention_days = ?,
                  target_respondent_group = ?, conversation_tone = ?, max_turns = ?,
                  completion_criteria = ?, updated_at = ?
              WHERE project_id = ?`,
        params: [
          s.confirmation_message,
          s.consent_required ? 1 : 0,
          s.consent_text,
          s.ai_disclosure_text,
          s.allow_anonymous ? 1 : 0,
          s.require_auth ? 1 : 0,
          s.access_code || null,
          s.deadline || null,
          s.response_limit ?? null,
          s.retention_days,
          s.target_respondent_group,
          s.conversation_tone,
          s.max_turns,
          s.completion_criteria,
          ts,
          id,
        ],
      });
    }

    if (d.objectives) {
      stmts.push({
        sql: "DELETE FROM research_objectives WHERE project_id = ?",
        params: [id],
      });
      d.objectives.forEach((obj, idx) => {
        stmts.push({
          sql: `INSERT INTO research_objectives (id, project_id, title, description, order_index, created_at)
                VALUES (?, ?, ?, ?, ?, ?)`,
          params: [obj.id || newId(), id, obj.title, obj.description ?? "", idx, ts],
        });
      });
    }

    if (d.dimensions) {
      const incomingIds = new Set(d.dimensions.map((x) => x.id).filter(Boolean));
      for (const oldDim of existing.dimensions) {
        if (!incomingIds.has(oldDim.id)) {
          stmts.push({
            sql: "DELETE FROM research_dimensions WHERE id = ?",
            params: [oldDim.id],
          });
        }
      }
      d.dimensions.forEach((dim, idx) => {
        const exists = dim.id && existing.dimensions.some((x) => x.id === dim.id);
        if (exists && dim.id) {
          stmts.push({
            sql: `UPDATE research_dimensions
                  SET name = ?, description = ?, priority = ?, exploration_prompts_json = ?, order_index = ?
                  WHERE id = ?`,
            params: [
              dim.name,
              dim.description ?? "",
              dim.priority ?? "required",
              JSON.stringify(dim.exploration_prompts ?? []),
              idx,
              dim.id,
            ],
          });
        } else {
          stmts.push({
            sql: `INSERT INTO research_dimensions (id, project_id, name, description, priority, exploration_prompts_json, order_index, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            params: [
              dim.id || newId(),
              id,
              dim.name,
              dim.description ?? "",
              dim.priority ?? "required",
              JSON.stringify(dim.exploration_prompts ?? []),
              idx,
              ts,
            ],
          });
        }
      });
    }

    await db.batch(stmts);

    await logAudit({
      workspaceId: session.workspace.id,
      userId: session.user.id,
      action:
        d.status && d.status !== existing.project.status
          ? `project.${d.status}`
          : "project.updated",
      entityType: "project",
      entityId: id,
      metadata: { title: d.title ?? existing.project.title },
    });

    const updated = await getFullProject(id, session.workspace.id);
    return NextResponse.json(updated);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update project" },
      { status: 500 }
    );
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  const body = await req.json().catch(() => ({}));
  if (body.action !== "duplicate") {
    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  }
  const source = await getFullProject(id, session.workspace.id);
  if (!source) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const duplicated = await createProjectRecord({
    workspaceId: session.workspace.id,
    userId: session.user.id,
    title: `${source.project.title} (Copy)`,
    description: source.project.description,
    folderName: source.project.folder_name,
    collectionMode: source.project.collection_mode,
    defaultInterface: source.project.default_interface,
    targetRespondentGroup: source.settings.target_respondent_group,
    conversationTone: source.settings.conversation_tone,
    objectives: source.objectives.map((o) => ({
      title: o.title,
      description: o.description,
    })),
    dimensions: source.dimensions.map((d) => ({
      name: d.name,
      description: d.description,
      priority: d.priority,
      exploration_prompts: d.exploration_prompts,
    })),
    sections: source.sections.map((sec) => ({
      title: sec.title,
      description: sec.description,
      has_page_break: sec.has_page_break,
      questions: source.questions
        .filter((q) => q.section_id === sec.id)
        .map((q) => ({
          type: q.type,
          title: q.title,
          description: q.description,
          placeholder: q.placeholder,
          required: q.required,
          options: q.options.map((o) => o.label),
          validation: q.validation as Record<string, unknown>,
        })),
    })),
  });

  return NextResponse.json(duplicated, { status: 201 });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role === "viewer") {
    return NextResponse.json(
      { error: "Viewers have read-only access to this workspace." },
      { status: 403 }
    );
  }
  const { id } = await context.params;
  const existing = await getFullProject(id, session.workspace.id);
  if (!existing) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }
  const db = await getDb();
  await db.execute(
    "DELETE FROM projects WHERE id = ? AND workspace_id = ?",
    id,
    session.workspace.id
  );
  await logAudit({
    workspaceId: session.workspace.id,
    userId: session.user.id,
    action: "project.deleted",
    entityType: "project",
    entityId: id,
    metadata: { title: existing.project.title },
  });
  return NextResponse.json({ ok: true });
}
