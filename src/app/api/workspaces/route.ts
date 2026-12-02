import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createWorkspaceForUser,
  generateUniqueWorkspaceSlug,
  getAuthSession,
  switchActiveWorkspace,
} from "@/lib/auth";
import { getDb, logAudit, nowIso } from "@/lib/db/sqlite";
import { slugify } from "@/lib/utils";

export async function GET() {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({
    activeWorkspace: session.workspace,
    workspaces: session.workspaces,
  });
}

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"),
    name: z.string().min(2).max(100),
    description: z.string().max(500).optional(),
    slug: z.string().max(60).optional(),
    isPublic: z.boolean().default(true),
  }),
  z.object({
    action: z.literal("switch"),
    workspaceId: z.string().min(1),
  }),
]);

export async function POST(req: Request) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = postSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    if (d.action === "create") {
      const created = await createWorkspaceForUser({
        sessionId: session.sessionId,
        userId: session.user.id,
        name: d.name,
        description: d.description,
        slug: d.slug,
        isPublic: d.isPublic,
      });
      return NextResponse.json({ ok: true, ...created }, { status: 201 });
    }

    const switched = await switchActiveWorkspace({
      sessionId: session.sessionId,
      userId: session.user.id,
      workspaceId: d.workspaceId,
    });
    return NextResponse.json({
      ok: true,
      workspace: switched.workspace,
      workspaces: switched.workspaces,
      role: switched.role,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Workspace operation failed" },
      { status: 400 }
    );
  }
}

const patchSchema = z.object({
  workspaceId: z.string().min(1),
  name: z.string().min(2).max(100).optional(),
  description: z.string().max(500).optional(),
  slug: z.string().min(2).max(60).optional(),
  isPublic: z.boolean().optional(),
});

export async function PATCH(req: Request) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid update" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const target = session.workspaces.find((w) => w.id === d.workspaceId);
    if (!target) {
      return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
    }
    if (target.role !== "owner" && target.role !== "admin") {
      return NextResponse.json(
        { error: "Only workspace owners or admins can update workspace settings." },
        { status: 403 }
      );
    }

    const db = await getDb();
    let nextSlug = target.slug;
    if (d.slug !== undefined) {
      const cleaned = slugify(d.slug);
      if (cleaned.length < 2) {
        return NextResponse.json(
          { error: "Workspace slug must be at least 2 characters." },
          { status: 400 }
        );
      }
      const conflict = await db.queryOne<{ id: string }>(
        "SELECT id FROM workspaces WHERE slug = ? AND id != ?",
        cleaned,
        target.id
      );
      if (conflict) {
        return NextResponse.json(
          { error: `Workspace slug "${cleaned}" is already in use.` },
          { status: 409 }
        );
      }
      nextSlug = cleaned;
    } else if (!nextSlug) {
      nextSlug = await generateUniqueWorkspaceSlug(db, d.name ?? target.name, target.id);
    }

    await db.execute(
      `UPDATE workspaces SET name = ?, slug = ?, description = ?, is_public = ?, updated_at = ? WHERE id = ?`,
      d.name?.trim() || target.name,
      nextSlug,
      d.description !== undefined ? d.description.trim() : target.description,
      d.isPublic === undefined ? (target.is_public ? 1 : 0) : d.isPublic ? 1 : 0,
      nowIso(),
      target.id
    );

    await logAudit({
      workspaceId: target.id,
      userId: session.user.id,
      action: "workspace.updated",
      entityType: "workspace",
      entityId: target.id,
      metadata: { name: d.name ?? target.name, slug: nextSlug },
    });

    const refreshed = await getAuthSession();
    return NextResponse.json({
      ok: true,
      workspace: refreshed?.workspace,
      workspaces: refreshed?.workspaces ?? [],
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not update workspace" },
      { status: 400 }
    );
  }
}

export async function DELETE(req: Request) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const workspaceId = url.searchParams.get("workspaceId");
  if (!workspaceId) {
    return NextResponse.json({ error: "Missing workspaceId" }, { status: 400 });
  }

  const target = session.workspaces.find((w) => w.id === workspaceId);
  if (!target) {
    return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
  }
  if (target.role !== "owner") {
    return NextResponse.json(
      { error: "Only the workspace owner can delete a workspace." },
      { status: 403 }
    );
  }
  if (session.workspaces.length <= 1) {
    return NextResponse.json(
      { error: "You must keep at least one workspace in your account." },
      { status: 400 }
    );
  }

  const fallback = session.workspaces.find((w) => w.id !== workspaceId)!;
  const db = await getDb();
  await db.batch([
    {
      sql: "UPDATE auth_sessions SET active_workspace_id = ? WHERE active_workspace_id = ?",
      params: [fallback.id, workspaceId],
    },
    {
      sql: "DELETE FROM workspaces WHERE id = ?",
      params: [workspaceId],
    },
  ]);

  const refreshed = await getAuthSession();
  return NextResponse.json({
    ok: true,
    workspace: refreshed?.workspace,
    workspaces: refreshed?.workspaces ?? [],
  });
}
