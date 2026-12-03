import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthSession } from "@/lib/auth";
import { getDb } from "@/lib/db/sqlite";
import { createProjectRecord, mapProjectRow } from "@/lib/db/projects";
import { RESEARCH_TEMPLATES } from "@/lib/db/templates";
import { buildServerTimingHeader, recordServerMetric } from "@/lib/server-perf";

export async function GET(req: Request) {
  const startedAt = performance.now();
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const folder = url.searchParams.get("folder");
  const search = url.searchParams.get("q")?.trim().toLowerCase();

  const db = await getDb();
  const dbStart = performance.now();
  const rows = await db.queryAll(
    `SELECT p.*,
            (SELECT COUNT(*) FROM submissions s WHERE s.project_id = p.id) as response_count,
            (SELECT COUNT(*) FROM submissions s WHERE s.project_id = p.id AND s.status = 'completed') as completed_count
     FROM projects p
     WHERE p.workspace_id = ?
     ORDER BY p.updated_at DESC`,
    session.workspace.id
  );
  const dbMs = performance.now() - dbStart;

  let projects = rows.map((r) => {
    const mapped = mapProjectRow(r);
    const total = Number(r.response_count ?? 0);
    const done = Number(r.completed_count ?? 0);
    mapped.completion_rate = total > 0 ? Math.round((done / total) * 100) : 0;
    return mapped;
  });

  if (status && status !== "all") {
    projects = projects.filter((p) => p.status === status);
  }
  if (folder && folder !== "all") {
    projects = projects.filter((p) => (p.folder_name ?? "Uncategorized") === folder);
  }
  if (search) {
    projects = projects.filter(
      (p) =>
        p.title.toLowerCase().includes(search) ||
        p.description.toLowerCase().includes(search) ||
        (p.folder_name?.toLowerCase().includes(search) ?? false)
    );
  }

  const totalMs = performance.now() - startedAt;
  recordServerMetric({
    route: "/api/projects",
    totalMs,
    dbMs,
    queryCount: 1,
    status: 200,
    cacheHit: false,
  });

  return NextResponse.json(
    { projects },
    {
      headers: {
        "Server-Timing": buildServerTimingHeader({ totalMs, dbMs, queryCount: 1 }),
      },
    }
  );
}

const createProjectSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(2000).optional(),
  folder_name: z.string().max(100).nullable().optional(),
  collection_mode: z.enum(["form_only", "conversational_only", "both"]).optional(),
  default_interface: z.enum(["form", "conversational"]).optional(),
  template_id: z.string().optional(),
});

export async function POST(req: Request) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role === "viewer") {
    return NextResponse.json(
      { error: "Viewers cannot create projects in this workspace." },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const parsed = createProjectSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid project payload" },
        { status: 400 }
      );
    }

    const input = parsed.data;

    if (input.template_id) {
      const tpl = RESEARCH_TEMPLATES.find((t) => t.id === input.template_id);
      if (!tpl) {
        return NextResponse.json({ error: "Template not found" }, { status: 404 });
      }
      const created = await createProjectRecord({
        workspaceId: session.workspace.id,
        userId: session.user.id,
        title: input.title?.trim() || tpl.name,
        description: input.description ?? tpl.description,
        folderName: input.folder_name ?? tpl.category,
        collectionMode: tpl.collection_mode,
        defaultInterface: tpl.default_interface,
        targetRespondentGroup: tpl.target_respondent_group,
        conversationTone: tpl.conversation_tone,
        objectives: tpl.objectives,
        dimensions: tpl.dimensions,
        sections: tpl.sections,
      });
      return NextResponse.json(created, { status: 201 });
    }

    if (!input.title?.trim()) {
      return NextResponse.json({ error: "Project title is required" }, { status: 400 });
    }

    const created = await createProjectRecord({
      workspaceId: session.workspace.id,
      userId: session.user.id,
      title: input.title.trim(),
      description: input.description ?? "",
      folderName: input.folder_name ?? null,
      collectionMode: input.collection_mode ?? "form_only",
      defaultInterface: input.default_interface,
    });

    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create project" },
      { status: 500 }
    );
  }
}
