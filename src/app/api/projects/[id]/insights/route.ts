import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthSession } from "@/lib/auth";
import { getDb, newId, nowIso } from "@/lib/db/sqlite";
import { getFullProject } from "@/lib/db/projects";
import {
  computeDescriptiveStats,
  runProjectIntelligencePipeline,
} from "@/lib/ai/services/analysis-and-reports";
import { safeJsonParse } from "@/lib/utils";
import { isAiConfigured } from "@/lib/ai/provider";
import type { InsightEvidenceRef } from "@/types/domain";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  const full = getFullProject(id, session.workspace.id);
  if (!full) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const db = getDb();
  const dimMap = new Map(full.dimensions.map((d) => [d.id, d.name]));

  const themeRows = db
    .prepare(
      `SELECT * FROM themes WHERE project_id = ? AND merged_into_id IS NULL ORDER BY is_excluded ASC, frequency_count DESC`
    )
    .all(id) as Array<Record<string, unknown>>;

  const themes = themeRows.map((t) => {
    const evRows = db
      .prepare("SELECT * FROM theme_evidence WHERE theme_id = ? ORDER BY created_at DESC")
      .all(String(t.id)) as Array<Record<string, unknown>>;
    return {
      id: String(t.id),
      project_id: String(t.project_id),
      name: String(t.name),
      description: String(t.description ?? ""),
      dimension_id: t.dimension_id ? String(t.dimension_id) : null,
      dimension_name: t.dimension_id ? dimMap.get(String(t.dimension_id)) ?? null : null,
      is_excluded: Boolean(t.is_excluded),
      frequency_count: Number(t.frequency_count ?? 0),
      respondent_percentage: Number(t.respondent_percentage ?? 0),
      evidence: evRows.map((e) => ({
        id: String(e.id),
        theme_id: String(e.theme_id),
        submission_id: String(e.submission_id),
        quote: String(e.quote),
        respondent_code: String(e.respondent_code),
        created_at: String(e.created_at),
      })),
    };
  });

  const insightRows = db
    .prepare("SELECT * FROM ai_insights WHERE project_id = ? ORDER BY created_at DESC")
    .all(id) as Array<Record<string, unknown>>;

  const insights = insightRows.map((i) => ({
    id: String(i.id),
    project_id: String(i.project_id),
    category: String(i.category),
    title: String(i.title),
    description: String(i.description),
    confidence_level: String(i.confidence_level),
    confidence_explanation: String(i.confidence_explanation ?? ""),
    evidence_refs: safeJsonParse<InsightEvidenceRef[]>(
      String(i.evidence_refs_json ?? "[]"),
      []
    ),
    is_verified: Boolean(i.is_verified),
    created_at: String(i.created_at),
  }));

  const stats = computeDescriptiveStats(id);

  return NextResponse.json({
    aiConfigured: isAiConfigured(),
    stats,
    themes,
    insights,
  });
}

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  const full = getFullProject(id, session.workspace.id);
  if (!full) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  try {
    const result = await runProjectIntelligencePipeline({
      projectId: id,
      workspaceId: session.workspace.id,
      userId: session.user.id,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Processing failed" },
      { status: 500 }
    );
  }
}

const patchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("rename_theme"),
    themeId: z.string(),
    name: z.string().min(2),
    description: z.string().optional(),
  }),
  z.object({
    action: z.literal("toggle_exclude_theme"),
    themeId: z.string(),
    isExcluded: z.boolean(),
  }),
  z.object({
    action: z.literal("merge_themes"),
    sourceThemeId: z.string(),
    targetThemeId: z.string(),
  }),
  z.object({
    action: z.literal("split_theme"),
    themeId: z.string(),
    newThemeName: z.string().min(2),
    evidenceIds: z.array(z.string()).min(1),
  }),
  z.object({
    action: z.literal("verify_insight"),
    insightId: z.string(),
    isVerified: z.boolean(),
  }),
]);

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  const full = getFullProject(id, session.workspace.id);
  if (!full) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const body = await req.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid action" },
      { status: 400 }
    );
  }

  const db = getDb();
  const ts = nowIso();
  const d = parsed.data;
  const totalSubs = Math.max(
    1,
    (
      db
        .prepare("SELECT COUNT(*) as c FROM submissions WHERE project_id = ?")
        .get(id) as { c: number }
    ).c
  );

  if (d.action === "rename_theme") {
    db.prepare(
      `UPDATE themes SET name = ?, description = COALESCE(?, description), updated_at = ?
       WHERE id = ? AND project_id = ?`
    ).run(d.name.trim(), d.description ?? null, ts, d.themeId, id);
    return NextResponse.json({ ok: true });
  }

  if (d.action === "toggle_exclude_theme") {
    db.prepare(
      `UPDATE themes SET is_excluded = ?, updated_at = ? WHERE id = ? AND project_id = ?`
    ).run(d.isExcluded ? 1 : 0, ts, d.themeId, id);
    return NextResponse.json({ ok: true });
  }

  if (d.action === "merge_themes") {
    if (d.sourceThemeId === d.targetThemeId) {
      return NextResponse.json({ error: "Cannot merge a theme into itself" }, { status: 400 });
    }
    db.prepare("UPDATE theme_evidence SET theme_id = ? WHERE theme_id = ?").run(
      d.targetThemeId,
      d.sourceThemeId
    );
    db.prepare("UPDATE themes SET merged_into_id = ?, updated_at = ? WHERE id = ? AND project_id = ?").run(
      d.targetThemeId,
      ts,
      d.sourceThemeId,
      id
    );
    const freq = (
      db
        .prepare("SELECT COUNT(DISTINCT submission_id) as c FROM theme_evidence WHERE theme_id = ?")
        .get(d.targetThemeId) as { c: number }
    ).c;
    const pct = Math.round((freq / totalSubs) * 1000) / 10;
    db.prepare(
      "UPDATE themes SET frequency_count = ?, respondent_percentage = ?, updated_at = ? WHERE id = ?"
    ).run(freq, pct, ts, d.targetThemeId);
    return NextResponse.json({ ok: true });
  }

  if (d.action === "split_theme") {
    const newThemeId = newId();
    db.prepare(
      `INSERT INTO themes (id, project_id, workspace_id, name, description, is_excluded, frequency_count, respondent_percentage, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'Split sub-theme created by researcher.', 0, 0, 0, ?, ?)`
    ).run(newThemeId, id, session.workspace.id, d.newThemeName.trim(), ts, ts);

    for (const evId of d.evidenceIds) {
      db.prepare("UPDATE theme_evidence SET theme_id = ? WHERE id = ? AND theme_id = ?").run(
        newThemeId,
        evId,
        d.themeId
      );
    }

    for (const tid of [d.themeId, newThemeId]) {
      const freq = (
        db
          .prepare("SELECT COUNT(DISTINCT submission_id) as c FROM theme_evidence WHERE theme_id = ?")
          .get(tid) as { c: number }
      ).c;
      const pct = Math.round((freq / totalSubs) * 1000) / 10;
      db.prepare(
        "UPDATE themes SET frequency_count = ?, respondent_percentage = ?, updated_at = ? WHERE id = ?"
      ).run(freq, pct, ts, tid);
    }
    return NextResponse.json({ ok: true, newThemeId });
  }

  if (d.action === "verify_insight") {
    db.prepare(
      "UPDATE ai_insights SET is_verified = ? WHERE id = ? AND project_id = ?"
    ).run(d.isVerified ? 1 : 0, d.insightId, id);
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
}
