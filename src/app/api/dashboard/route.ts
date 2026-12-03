import { NextResponse } from "next/server";
import { getAuthSession } from "@/lib/auth";
import { getDb } from "@/lib/db/sqlite";
import { safeJsonParse } from "@/lib/utils";
import { buildServerTimingHeader, recordServerMetric } from "@/lib/server-perf";

export async function GET(req: Request) {
  const startedAt = performance.now();
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const includeDemo = url.searchParams.get("includeDemo") !== "false";
  const wsId = session.workspace.id;
  const db = await getDb();

  const demoFilterP = includeDemo ? "" : " AND p.is_demo = 0";
  const demoFilterS = includeDemo ? "" : " AND s.is_demo = 0";

  const dbStart = performance.now();
  const [totalsRow, subStatsRow, trendRows, recentProjects, activityRows] =
    await Promise.all([
      db.queryOne<Record<string, number | null>>(
        `SELECT
          COUNT(*) as total_forms,
          SUM(CASE WHEN p.status = 'published' THEN 1 ELSE 0 END) as active_projects,
          SUM(CASE WHEN p.is_demo = 1 THEN 1 ELSE 0 END) as demo_projects
         FROM projects p
         WHERE p.workspace_id = ? ${demoFilterP}`,
        wsId
      ),
      db.queryOne<Record<string, number | null>>(
        `SELECT
          COUNT(*) as total_responses,
          SUM(CASE WHEN s.status = 'completed' THEN 1 ELSE 0 END) as completed_responses,
          SUM(CASE WHEN s.collection_mode = 'conversational' THEN 1 ELSE 0 END) as conversational_responses,
          SUM(CASE WHEN s.collection_mode = 'form' THEN 1 ELSE 0 END) as form_responses,
          SUM(CASE WHEN s.is_demo = 1 THEN 1 ELSE 0 END) as demo_responses
         FROM submissions s
         WHERE s.workspace_id = ? ${demoFilterS}`,
        wsId
      ),
      db.queryAll(
        `SELECT substr(s.submitted_at, 1, 10) as day,
                COUNT(*) as count,
                SUM(CASE WHEN s.collection_mode = 'form' THEN 1 ELSE 0 END) as form_count,
                SUM(CASE WHEN s.collection_mode = 'conversational' THEN 1 ELSE 0 END) as conv_count
         FROM submissions s
         WHERE s.workspace_id = ? ${demoFilterS}
         GROUP BY substr(s.submitted_at, 1, 10)
         ORDER BY day ASC
         LIMIT 30`,
        wsId
      ),
      db.queryAll(
        `SELECT p.*,
                (SELECT COUNT(*) FROM submissions s WHERE s.project_id = p.id ${demoFilterS}) as response_count
         FROM projects p
         WHERE p.workspace_id = ? ${demoFilterP}
         ORDER BY p.updated_at DESC
         LIMIT 10`,
        wsId
      ),
      db.queryAll(
        `SELECT a.*, u.name as user_name
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.user_id
         WHERE a.workspace_id = ?
         ORDER BY a.created_at DESC
         LIMIT 12`,
        wsId
      ),
    ]);
  const dbMs = performance.now() - dbStart;

  const totals = totalsRow ?? {};
  const subStats = subStatsRow ?? {};
  const totalResponses = Number(subStats.total_responses ?? 0);
  const completedResponses = Number(subStats.completed_responses ?? 0);
  const completionRate =
    totalResponses > 0 ? Math.round((completedResponses / totalResponses) * 100) : 0;

  const recentActivity = activityRows.map((row) => ({
    id: String(row.id),
    action: String(row.action),
    entity_type: String(row.entity_type),
    entity_id: row.entity_id ? String(row.entity_id) : null,
    user_name: row.user_name ? String(row.user_name) : "System",
    metadata: safeJsonParse<Record<string, unknown>>(
      String(row.metadata_json ?? "{}"),
      {}
    ),
    created_at: String(row.created_at),
  }));

  const totalMs = performance.now() - startedAt;
  recordServerMetric({
    route: "/api/dashboard",
    totalMs,
    dbMs,
    queryCount: 5,
    status: 200,
    cacheHit: false,
  });

  return NextResponse.json(
    {
      metrics: {
        totalForms: Number(totals.total_forms ?? 0),
        activeProjects: Number(totals.active_projects ?? 0),
        demoProjects: Number(totals.demo_projects ?? 0),
        totalResponses,
        completedResponses,
        completionRate,
        conversationalResponses: Number(subStats.conversational_responses ?? 0),
        formResponses: Number(subStats.form_responses ?? 0),
        demoResponses: Number(subStats.demo_responses ?? 0),
      },
      trend: trendRows.map((r) => ({
        day: String(r.day),
        count: Number(r.count),
        form: Number(r.form_count),
        conversational: Number(r.conv_count),
      })),
      recentProjects: recentProjects.map((p) => ({
        id: String(p.id),
        title: String(p.title),
        slug: String(p.slug),
        folder_name: p.folder_name ? String(p.folder_name) : null,
        status: String(p.status),
        collection_mode: String(p.collection_mode),
        default_interface: String(p.default_interface),
        is_demo: Boolean(p.is_demo),
        response_count: Number(p.response_count ?? 0),
        updated_at: String(p.updated_at),
      })),
      recentActivity,
    },
    {
      headers: {
        "Server-Timing": buildServerTimingHeader({ totalMs, dbMs, queryCount: 5 }),
      },
    }
  );
}
