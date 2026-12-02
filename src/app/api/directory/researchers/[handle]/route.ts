import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/sqlite";

export async function GET(
  _req: Request,
  context: { params: Promise<{ handle: string }> }
) {
  const { handle } = await context.params;
  const cleanHandle = handle.replace(/^@/, "").trim().toLowerCase();
  const db = await getDb();

  const user = await db.queryOne(
    `SELECT id, name, handle, affiliation, bio, research_interests, created_at
     FROM users
     WHERE LOWER(handle) = ? AND is_public = 1`,
    cleanHandle
  );

  if (!user) {
    return NextResponse.json({ error: "Public researcher profile not found" }, { status: 404 });
  }

  const workspaces = (
    await db.queryAll(
      `SELECT w.id, w.name, w.slug, w.description, wm.role,
              (SELECT COUNT(*) FROM projects p WHERE p.workspace_id = w.id AND p.status = 'published' AND p.is_demo = 0) as published_study_count
       FROM workspace_members wm
       JOIN workspaces w ON w.id = wm.workspace_id
       WHERE wm.user_id = ? AND w.is_public = 1
       ORDER BY wm.created_at ASC`,
      String(user.id)
    )
  ).map((w) => ({
    id: String(w.id),
    name: String(w.name),
    slug: String(w.slug),
    description: String(w.description ?? ""),
    role: String(w.role),
    published_study_count: Number(w.published_study_count ?? 0),
  }));

  const studies = (
    await db.queryAll(
      `SELECT p.id, p.title, p.description, p.slug, p.collection_mode, p.published_at,
              w.name as workspace_name, w.slug as workspace_slug
       FROM projects p
       JOIN workspaces w ON w.id = p.workspace_id
       WHERE p.created_by = ? AND p.status = 'published' AND p.is_demo = 0 AND w.is_public = 1
       ORDER BY p.published_at DESC, p.updated_at DESC`,
      String(user.id)
    )
  ).map((p) => ({
    id: String(p.id),
    title: String(p.title),
    description: String(p.description ?? ""),
    slug: String(p.slug),
    collection_mode: String(p.collection_mode),
    published_at: p.published_at ? String(p.published_at) : null,
    workspace_name: String(p.workspace_name),
    workspace_slug: String(p.workspace_slug),
  }));

  return NextResponse.json({
    researcher: {
      id: String(user.id),
      name: String(user.name),
      handle: String(user.handle),
      affiliation: String(user.affiliation ?? ""),
      bio: String(user.bio ?? ""),
      research_interests: String(user.research_interests ?? ""),
      created_at: String(user.created_at),
    },
    workspaces,
    studies,
  });
}
