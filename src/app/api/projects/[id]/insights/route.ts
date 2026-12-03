import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthSession } from "@/lib/auth";
import { getDb, newId, nowIso } from "@/lib/db/sqlite";
import { getFullProject } from "@/lib/db/projects";
import {
  computeContradictionsAndLimitations,
  computeDescriptiveStats,
  computeResearchCoverageAndComparison,
  runProjectIntelligencePipeline,
} from "@/lib/ai/services/analysis-and-reports";
import { safeJsonParse } from "@/lib/utils";
import { isAiConfigured } from "@/lib/ai/provider";
import { buildServerTimingHeader, recordServerMetric } from "@/lib/server-perf";
import {
  normalizeInsightCategory,
  type InsightEvidenceRef,
} from "@/types/domain";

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
  if (!full) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const db = await getDb();
  const dimMap = new Map(full.dimensions.map((d) => [d.id, d.name]));

  // Single batched parallel round: eliminates N+1 theme_evidence queries and 3x redundant getFullProject calls
  const [
    themeRows,
    allEvRows,
    insightRows,
    stats,
    coverageAndComparison,
    contradictionsAndLimitations,
    lastAudit,
    aiConfigured,
  ] = await Promise.all([
    db.queryAll(
      `SELECT * FROM themes WHERE project_id = ? AND merged_into_id IS NULL ORDER BY is_excluded ASC, frequency_count DESC`,
      id
    ),
    db.queryAll(
      `SELECT te.* FROM theme_evidence te
       JOIN themes t ON t.id = te.theme_id
       WHERE t.project_id = ? AND t.merged_into_id IS NULL
       ORDER BY te.created_at DESC`,
      id
    ),
    db.queryAll(
      "SELECT * FROM ai_insights WHERE project_id = ? ORDER BY created_at DESC",
      id
    ),
    computeDescriptiveStats(id, full),
    computeResearchCoverageAndComparison(id, full),
    computeContradictionsAndLimitations(id, full),
    db.queryOne(
      `SELECT metadata_json, created_at FROM audit_logs
       WHERE workspace_id = ? AND entity_id = ? AND action = 'insights.processed'
       ORDER BY created_at DESC LIMIT 1`,
      session.workspace.id,
      id
    ),
    isAiConfigured(),
  ]);
  const dbMs = performance.now() - dbStart;

  const evByTheme = new Map<
    string,
    Array<{
      id: string;
      theme_id: string;
      submission_id: string;
      quote: string;
      respondent_code: string;
      created_at: string;
    }>
  >();
  for (const e of allEvRows) {
    const tid = String(e.theme_id);
    const list = evByTheme.get(tid) ?? [];
    list.push({
      id: String(e.id),
      theme_id: tid,
      submission_id: String(e.submission_id),
      quote: String(e.quote),
      respondent_code: String(e.respondent_code),
      created_at: String(e.created_at),
    });
    evByTheme.set(tid, list);
  }

  const themes = themeRows.map((t) => ({
    id: String(t.id),
    project_id: String(t.project_id),
    name: String(t.name),
    description: String(t.description ?? ""),
    dimension_id: t.dimension_id ? String(t.dimension_id) : null,
    dimension_name: t.dimension_id
      ? dimMap.get(String(t.dimension_id)) ?? null
      : null,
    is_excluded: Boolean(t.is_excluded),
    frequency_count: Number(t.frequency_count ?? 0),
    respondent_percentage: Number(t.respondent_percentage ?? 0),
    evidence: evByTheme.get(String(t.id)) ?? [],
  }));

  const insights = insightRows.map((i) => ({
    id: String(i.id),
    project_id: String(i.project_id),
    category: normalizeInsightCategory(String(i.category)),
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

  const lastProcessedMeta = lastAudit
    ? {
        ...safeJsonParse<Record<string, unknown>>(
          String(lastAudit.metadata_json ?? "{}"),
          {}
        ),
        processedAt: String(lastAudit.created_at),
      }
    : null;

  const totalMs = performance.now() - startedAt;
  recordServerMetric({
    route: "/api/projects/[id]/insights",
    totalMs,
    dbMs,
    queryCount: 15,
    status: 200,
    cacheHit: false,
  });

  return NextResponse.json(
    {
      aiConfigured,
      stats,
      themes,
      insights,
      researchCoverage: coverageAndComparison.dimensionCoverage,
      emergentThemes: coverageAndComparison.emergentThemes,
      crossRespondent: coverageAndComparison.crossRespondent,
      contradictions: contradictionsAndLimitations.contradictions,
      analyticalLimitations: contradictionsAndLimitations.analyticalLimitations,
      lastProcessedMeta,
    },
    {
      headers: {
        "Server-Timing": buildServerTimingHeader({ totalMs, dbMs, queryCount: 15 }),
      },
    }
  );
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
  const full = await getFullProject(id, session.workspace.id);
  if (!full) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const enableCrossValidation = Boolean(
      body && typeof body === "object" && "crossValidate" in body && body.crossValidate
    );
    const result = await runProjectIntelligencePipeline({
      projectId: id,
      workspaceId: session.workspace.id,
      userId: session.user.id,
      enableCrossValidation,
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
  if (session.workspace.role === "viewer") {
    return NextResponse.json({ error: "Viewers have read-only access." }, { status: 403 });
  }
  const { id } = await context.params;
  const full = await getFullProject(id, session.workspace.id);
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

  const db = await getDb();
  const ts = nowIso();
  const d = parsed.data;
  const subCntRow = await db.queryOne<{ c: number }>(
    "SELECT COUNT(*) as c FROM submissions WHERE project_id = ?",
    id
  );
  const totalSubs = Math.max(1, Number(subCntRow?.c ?? 1));

  if (d.action === "rename_theme") {
    await db.execute(
      `UPDATE themes SET name = ?, description = COALESCE(?, description), updated_at = ?
       WHERE id = ? AND project_id = ?`,
      d.name.trim(),
      d.description ?? null,
      ts,
      d.themeId,
      id
    );
    return NextResponse.json({ ok: true });
  }

  if (d.action === "toggle_exclude_theme") {
    await db.execute(
      `UPDATE themes SET is_excluded = ?, updated_at = ? WHERE id = ? AND project_id = ?`,
      d.isExcluded ? 1 : 0,
      ts,
      d.themeId,
      id
    );
    return NextResponse.json({ ok: true });
  }

  if (d.action === "merge_themes") {
    if (d.sourceThemeId === d.targetThemeId) {
      return NextResponse.json(
        { error: "Cannot merge a theme into itself" },
        { status: 400 }
      );
    }
    await db.batch([
      {
        sql: "UPDATE theme_evidence SET theme_id = ? WHERE theme_id = ?",
        params: [d.targetThemeId, d.sourceThemeId],
      },
      {
        sql: "UPDATE themes SET merged_into_id = ?, updated_at = ? WHERE id = ? AND project_id = ?",
        params: [d.targetThemeId, ts, d.sourceThemeId, id],
      },
    ]);
    const freqRow = await db.queryOne<{ c: number }>(
      "SELECT COUNT(DISTINCT submission_id) as c FROM theme_evidence WHERE theme_id = ?",
      d.targetThemeId
    );
    const freq = Number(freqRow?.c ?? 0);
    const pct = Math.round((freq / totalSubs) * 1000) / 10;
    await db.execute(
      "UPDATE themes SET frequency_count = ?, respondent_percentage = ?, updated_at = ? WHERE id = ?",
      freq,
      pct,
      ts,
      d.targetThemeId
    );
    return NextResponse.json({ ok: true });
  }

  if (d.action === "split_theme") {
    const newThemeId = newId();
    await db.execute(
      `INSERT INTO themes (id, project_id, workspace_id, name, description, is_excluded, frequency_count, respondent_percentage, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'Split sub-theme created by researcher.', 0, 0, 0, ?, ?)`,
      newThemeId,
      id,
      session.workspace.id,
      d.newThemeName.trim(),
      ts,
      ts
    );

    await db.batch(
      d.evidenceIds.map((evId) => ({
        sql: "UPDATE theme_evidence SET theme_id = ? WHERE id = ? AND theme_id = ?",
        params: [newThemeId, evId, d.themeId],
      }))
    );

    for (const tid of [d.themeId, newThemeId]) {
      const freqRow = await db.queryOne<{ c: number }>(
        "SELECT COUNT(DISTINCT submission_id) as c FROM theme_evidence WHERE theme_id = ?",
        tid
      );
      const freq = Number(freqRow?.c ?? 0);
      const pct = Math.round((freq / totalSubs) * 1000) / 10;
      await db.execute(
        "UPDATE themes SET frequency_count = ?, respondent_percentage = ?, updated_at = ? WHERE id = ?",
        freq,
        pct,
        ts,
        tid
      );
    }
    return NextResponse.json({ ok: true, newThemeId });
  }

  if (d.action === "verify_insight") {
    await db.execute(
      "UPDATE ai_insights SET is_verified = ? WHERE id = ? AND project_id = ?",
      d.isVerified ? 1 : 0,
      d.insightId,
      id
    );
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
}
