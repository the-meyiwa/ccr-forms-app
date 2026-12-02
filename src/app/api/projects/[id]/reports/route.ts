import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthSession } from "@/lib/auth";
import { getDb, nowIso } from "@/lib/db/sqlite";
import { getFullProject } from "@/lib/db/projects";
import { generateResearchReport } from "@/lib/ai/services/analysis-and-reports";
import { safeJsonParse } from "@/lib/utils";
import type { ReportSection } from "@/types/domain";

export async function GET(
  _req: Request,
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

  const db = await getDb();
  const rows = await db.queryAll(
    "SELECT * FROM reports WHERE project_id = ? ORDER BY version DESC, created_at DESC",
    id
  );

  return NextResponse.json({
    reports: rows.map((r) => ({
      id: String(r.id),
      project_id: String(r.project_id),
      title: String(r.title),
      status: String(r.status),
      sections: safeJsonParse<ReportSection[]>(String(r.sections_json ?? "[]"), []),
      generated_by: String(r.generated_by),
      version: Number(r.version),
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
    })),
  });
}

export async function POST(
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

  try {
    const body = await req.json().catch(() => ({}));
    const selectedSectionKeys =
      body &&
      typeof body === "object" &&
      "sectionKeys" in body &&
      Array.isArray(body.sectionKeys)
        ? body.sectionKeys.map((k: unknown) => String(k))
        : undefined;

    const result = await generateResearchReport({
      projectId: id,
      workspaceId: session.workspace.id,
      userId: session.user.id,
      selectedSectionKeys,
    });
    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate report" },
      { status: 500 }
    );
  }
}

const patchReportSchema = z.object({
  reportId: z.string(),
  title: z.string().min(2).optional(),
  status: z.enum(["draft", "final"]).optional(),
  sections: z
    .array(
      z.object({
        key: z.string(),
        title: z.string(),
        content: z.string(),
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
  if (session.workspace.role === "viewer") {
    return NextResponse.json({ error: "Viewers have read-only access." }, { status: 403 });
  }
  const { id } = await context.params;
  const body = await req.json();
  const parsed = patchReportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid report update" }, { status: 400 });
  }

  const db = await getDb();
  const existing = await db.queryOne(
    "SELECT * FROM reports WHERE id = ? AND project_id = ? AND workspace_id = ?",
    parsed.data.reportId,
    id,
    session.workspace.id
  );
  if (!existing) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  await db.execute(
    `UPDATE reports SET title = ?, status = ?, sections_json = ?, updated_at = ? WHERE id = ?`,
    parsed.data.title ?? String(existing.title),
    parsed.data.status ?? String(existing.status),
    parsed.data.sections
      ? JSON.stringify(parsed.data.sections)
      : String(existing.sections_json),
    nowIso(),
    parsed.data.reportId
  );

  return NextResponse.json({ ok: true });
}

export async function DELETE(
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
  const url = new URL(req.url);
  const reportId = url.searchParams.get("reportId");
  if (!reportId) {
    return NextResponse.json({ error: "Missing reportId" }, { status: 400 });
  }
  const db = await getDb();
  await db.execute(
    "DELETE FROM reports WHERE id = ? AND project_id = ? AND workspace_id = ?",
    reportId,
    id,
    session.workspace.id
  );
  return NextResponse.json({ ok: true });
}
