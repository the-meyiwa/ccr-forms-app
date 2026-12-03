import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/sqlite";
import { buildServerTimingHeader, recordServerMetric } from "@/lib/server-perf";

export async function GET(req: Request) {
  const startedAt = performance.now();
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const type = url.searchParams.get("type") ?? "all";
  const db = await getDb();

  const like = `%${q}%`;
  const needWorkspaces = type === "all" || type === "workspaces";
  const needResearchers = type === "all" || type === "researchers";
  const needStudies = type === "all" || type === "studies";
  const queryCount =
    (needWorkspaces ? 1 : 0) + (needResearchers ? 1 : 0) + (needStudies ? 1 : 0);

  const dbStart = performance.now();
  const [workspaceRows, researcherRows, studyRows] = await Promise.all([
    needWorkspaces
      ? db.queryAll(
          q
            ? `SELECT w.id, w.name, w.slug, w.description, w.created_at,
                      (SELECT COUNT(*) FROM workspace_members wm WHERE wm.workspace_id = w.id) as member_count,
                      (SELECT COUNT(*) FROM projects p WHERE p.workspace_id = w.id AND p.status = 'published' AND p.is_demo = 0) as published_study_count
               FROM workspaces w
               WHERE w.is_public = 1
                 AND (LOWER(w.name) LIKE ? OR LOWER(w.slug) LIKE ? OR LOWER(w.description) LIKE ?)
               ORDER BY published_study_count DESC, w.updated_at DESC
               LIMIT 30`
            : `SELECT w.id, w.name, w.slug, w.description, w.created_at,
                      (SELECT COUNT(*) FROM workspace_members wm WHERE wm.workspace_id = w.id) as member_count,
                      (SELECT COUNT(*) FROM projects p WHERE p.workspace_id = w.id AND p.status = 'published' AND p.is_demo = 0) as published_study_count
               FROM workspaces w
               WHERE w.is_public = 1
               ORDER BY published_study_count DESC, w.updated_at DESC
               LIMIT 30`,
          ...(q ? [like, like, like] : [])
        )
      : Promise.resolve([]),
    needResearchers
      ? db.queryAll(
          q
            ? `SELECT u.id, u.name, u.handle, u.affiliation, u.bio, u.research_interests, u.created_at,
                      (SELECT COUNT(*) FROM workspace_members wm
                       JOIN workspaces w ON w.id = wm.workspace_id
                       WHERE wm.user_id = u.id AND w.is_public = 1) as public_workspace_count,
                      (SELECT COUNT(*) FROM projects p
                       JOIN workspaces w ON w.id = p.workspace_id
                       WHERE p.created_by = u.id AND p.status = 'published' AND p.is_demo = 0 AND w.is_public = 1) as published_study_count
               FROM users u
               WHERE u.is_public = 1 AND u.handle IS NOT NULL AND u.handle != ''
                 AND (LOWER(u.name) LIKE ? OR LOWER(u.handle) LIKE ? OR LOWER(u.affiliation) LIKE ? OR LOWER(u.bio) LIKE ? OR LOWER(u.research_interests) LIKE ?)
               ORDER BY published_study_count DESC, u.created_at DESC
               LIMIT 30`
            : `SELECT u.id, u.name, u.handle, u.affiliation, u.bio, u.research_interests, u.created_at,
                      (SELECT COUNT(*) FROM workspace_members wm
                       JOIN workspaces w ON w.id = wm.workspace_id
                       WHERE wm.user_id = u.id AND w.is_public = 1) as public_workspace_count,
                      (SELECT COUNT(*) FROM projects p
                       JOIN workspaces w ON w.id = p.workspace_id
                       WHERE p.created_by = u.id AND p.status = 'published' AND p.is_demo = 0 AND w.is_public = 1) as published_study_count
               FROM users u
               WHERE u.is_public = 1 AND u.handle IS NOT NULL AND u.handle != ''
               ORDER BY published_study_count DESC, u.created_at DESC
               LIMIT 30`,
          ...(q ? [like, like, like, like, like] : [])
        )
      : Promise.resolve([]),
    needStudies
      ? db.queryAll(
          q
            ? `SELECT p.id, p.title, p.description, p.slug, p.collection_mode, p.published_at,
                      w.name as workspace_name, w.slug as workspace_slug
               FROM projects p
               JOIN workspaces w ON w.id = p.workspace_id
               WHERE p.status = 'published' AND p.is_demo = 0 AND w.is_public = 1
                 AND (LOWER(p.title) LIKE ? OR LOWER(p.description) LIKE ? OR LOWER(w.name) LIKE ?)
               ORDER BY p.published_at DESC, p.updated_at DESC
               LIMIT 30`
            : `SELECT p.id, p.title, p.description, p.slug, p.collection_mode, p.published_at,
                      w.name as workspace_name, w.slug as workspace_slug
               FROM projects p
               JOIN workspaces w ON w.id = p.workspace_id
               WHERE p.status = 'published' AND p.is_demo = 0 AND w.is_public = 1
               ORDER BY p.published_at DESC, p.updated_at DESC
               LIMIT 30`,
          ...(q ? [like, like, like] : [])
        )
      : Promise.resolve([]),
  ]);
  const dbMs = performance.now() - dbStart;

  const workspaces = workspaceRows.map((w) => ({
    id: String(w.id),
    name: String(w.name),
    slug: String(w.slug),
    description: String(w.description ?? ""),
    member_count: Number(w.member_count ?? 0),
    published_study_count: Number(w.published_study_count ?? 0),
    created_at: String(w.created_at),
  }));

  const researchers = researcherRows.map((u) => ({
    id: String(u.id),
    name: String(u.name),
    handle: String(u.handle),
    affiliation: String(u.affiliation ?? ""),
    bio: String(u.bio ?? ""),
    research_interests: String(u.research_interests ?? ""),
    public_workspace_count: Number(u.public_workspace_count ?? 0),
    published_study_count: Number(u.published_study_count ?? 0),
    created_at: String(u.created_at),
  }));

  const studies = studyRows.map((p) => ({
    id: String(p.id),
    title: String(p.title),
    description: String(p.description ?? ""),
    slug: String(p.slug),
    collection_mode: String(p.collection_mode),
    published_at: p.published_at ? String(p.published_at) : null,
    workspace_name: String(p.workspace_name),
    workspace_slug: String(p.workspace_slug),
  }));

  const totalMs = performance.now() - startedAt;
  recordServerMetric({
    route: "/api/directory",
    totalMs,
    dbMs,
    queryCount,
    status: 200,
    cacheHit: false,
  });

  return NextResponse.json(
    {
      query: q,
      workspaces,
      researchers,
      studies,
    },
    {
      headers: {
        "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60",
        "Server-Timing": buildServerTimingHeader({ totalMs, dbMs, queryCount }),
      },
    }
  );
}
