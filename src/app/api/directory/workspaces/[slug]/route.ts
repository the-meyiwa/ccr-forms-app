import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/sqlite";

export async function GET(
  _req: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const db = await getDb();

  const ws = await db.queryOne(
    `SELECT id, name, slug, description, created_at
     FROM workspaces
     WHERE slug = ? AND is_public = 1`,
    slug
  );

  if (!ws) {
    return NextResponse.json({ error: "Public workspace not found" }, { status: 404 });
  }

  const members = (
    await db.queryAll(
      `SELECT u.id, u.name, u.handle, u.affiliation, wm.role
       FROM workspace_members wm
       JOIN users u ON u.id = wm.user_id
       WHERE wm.workspace_id = ? AND u.is_public = 1 AND u.handle IS NOT NULL
       ORDER BY wm.created_at ASC`,
      String(ws.id)
    )
  ).map((m) => ({
    id: String(m.id),
    name: String(m.name),
    handle: String(m.handle),
    affiliation: String(m.affiliation ?? ""),
    role: String(m.role),
  }));

  const studies = (
    await db.queryAll(
      `SELECT id, title, description, slug, collection_mode, published_at
       FROM projects
       WHERE workspace_id = ? AND status = 'published' AND is_demo = 0
       ORDER BY published_at DESC, updated_at DESC`,
      String(ws.id)
    )
  ).map((p) => ({
    id: String(p.id),
    title: String(p.title),
    description: String(p.description ?? ""),
    slug: String(p.slug),
    collection_mode: String(p.collection_mode),
    published_at: p.published_at ? String(p.published_at) : null,
  }));

  return NextResponse.json({
    workspace: {
      id: String(ws.id),
      name: String(ws.name),
      slug: String(ws.slug),
      description: String(ws.description ?? ""),
      created_at: String(ws.created_at),
    },
    members,
    studies,
  });
}
