import { NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { getAuthSession } from "@/lib/auth";
import { getDb, newId, nowIso, logAudit } from "@/lib/db/sqlite";
import { getAiConfig, getAiUsageSummary, getRecentAiUsage } from "@/lib/ai/provider";
import { isSupabaseConfigured } from "@/lib/supabase/server";
import { getCloudflareEnv } from "@/lib/cloudflare-env";
import { safeJsonParse } from "@/lib/utils";

export async function GET(req: Request) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = await getDb();
  const wsId = session.workspace.id;
  const url = new URL(req.url);
  const view = url.searchParams.get("view") ?? "overview";

  if (view === "respondents") {
    const rows = await db.queryAll(
      `SELECT r.*,
              COUNT(s.id) as submission_count,
              MAX(s.submitted_at) as last_submission_at
       FROM respondents r
       LEFT JOIN submissions s ON s.respondent_id = r.id
       WHERE r.workspace_id = ?
       GROUP BY r.id
       ORDER BY r.created_at DESC`,
      wsId
    );

    return NextResponse.json({
      respondents: rows.map((r) => ({
        id: String(r.id),
        anonymous_code: String(r.anonymous_code),
        display_name: r.is_anonymous
          ? null
          : r.display_name
          ? String(r.display_name)
          : null,
        email: r.is_anonymous ? null : r.email ? String(r.email) : null,
        is_anonymous: Boolean(r.is_anonymous),
        demographics: safeJsonParse<Record<string, string>>(
          String(r.demographics_json ?? "{}"),
          {}
        ),
        consent_given: Boolean(r.consent_given),
        consent_timestamp: r.consent_timestamp ? String(r.consent_timestamp) : null,
        created_at: String(r.created_at),
        submission_count: Number(r.submission_count ?? 0),
        last_submission_at: r.last_submission_at
          ? String(r.last_submission_at)
          : null,
      })),
    });
  }

  if (view === "reports") {
    const rows = await db.queryAll(
      `SELECT rep.*, p.title as project_title, p.slug as project_slug
       FROM reports rep
       JOIN projects p ON p.id = rep.project_id
       WHERE rep.workspace_id = ?
       ORDER BY rep.updated_at DESC`,
      wsId
    );

    return NextResponse.json({
      reports: rows.map((r) => ({
        id: String(r.id),
        project_id: String(r.project_id),
        project_title: String(r.project_title),
        project_slug: String(r.project_slug),
        title: String(r.title),
        status: String(r.status),
        version: Number(r.version),
        generated_by: String(r.generated_by),
        created_at: String(r.created_at),
        updated_at: String(r.updated_at),
      })),
    });
  }

  if (view === "insights") {
    const rows = await db.queryAll(
      `SELECT i.*, p.title as project_title
       FROM ai_insights i
       JOIN projects p ON p.id = i.project_id
       WHERE i.workspace_id = ?
       ORDER BY i.created_at DESC
       LIMIT 50`,
      wsId
    );

    const projectSummaries = await db.queryAll(
      `SELECT p.id, p.title, p.status,
              (SELECT COUNT(*) FROM submissions s WHERE s.project_id = p.id) as responses,
              (SELECT COUNT(*) FROM themes t WHERE t.project_id = p.id AND t.is_excluded = 0) as themes,
              (SELECT COUNT(*) FROM ai_insights i WHERE i.project_id = p.id) as insights
       FROM projects p
       WHERE p.workspace_id = ?
       ORDER BY p.updated_at DESC`,
      wsId
    );

    return NextResponse.json({
      projectSummaries,
      insights: rows.map((r) => ({
        id: String(r.id),
        project_id: String(r.project_id),
        project_title: String(r.project_title),
        category: String(r.category),
        title: String(r.title),
        description: String(r.description),
        confidence_level: String(r.confidence_level),
        is_verified: Boolean(r.is_verified),
        created_at: String(r.created_at),
      })),
    });
  }

  if (view === "team") {
    const members = await db.queryAll(
      `SELECT wm.*, u.name as user_name, u.email as user_email
       FROM workspace_members wm
       JOIN users u ON u.id = wm.user_id
       WHERE wm.workspace_id = ?
       ORDER BY wm.created_at ASC`,
      wsId
    );

    const auditLogs = (
      await db.queryAll(
        `SELECT a.*, u.name as user_name
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.user_id
         WHERE a.workspace_id = ?
         ORDER BY a.created_at DESC
         LIMIT 30`,
        wsId
      )
    ).map((a) => ({
      id: String(a.id),
      action: String(a.action),
      entity_type: String(a.entity_type),
      user_name: a.user_name ? String(a.user_name) : "System",
      metadata: safeJsonParse<Record<string, unknown>>(
        String(a.metadata_json ?? "{}"),
        {}
      ),
      created_at: String(a.created_at),
    }));

    return NextResponse.json({ members, auditLogs });
  }

  if (view === "integrations") {
    const ai = await getAiConfig();
    const cfEnv = await getCloudflareEnv();
    return NextResponse.json({
      ai: {
        configured: ai.configured,
        mode: ai.mode,
        baseUrl: ai.baseUrl,
        model: ai.model,
        timeoutMs: ai.timeoutMs,
        maxRetries: ai.maxRetries,
        fallbackEnabled: ai.fallbackEnabled,
        crossValidationEnabled: ai.crossValidationEnabled,
        providers: ai.providers,
        routing: ai.routing,
        errors: ai.errors,
        warnings: ai.warnings,
      },
      supabase: {
        configured: await isSupabaseConfigured(),
        localFallback:
          db.driver === "d1"
            ? "Cloudflare D1 (ccr-forms-db)"
            : "Local SQLite (data/ccr-forms.db)",
      },
      cloudflare: {
        d1Active: db.driver === "d1",
        r2Active: Boolean(cfEnv?.UPLOADS),
      },
      usageSummary: getAiUsageSummary(),
      recentUsage: getRecentAiUsage(),
    });
  }

  return NextResponse.json({ workspace: session.workspace, user: session.user });
}

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("invite_member"),
    name: z.string().min(2),
    email: z.string().email(),
    role: z.enum(["admin", "researcher", "viewer"]),
  }),
  z.object({
    action: z.literal("delete_respondent"),
    respondentId: z.string(),
  }),
]);

export async function POST(req: Request) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 }
    );
  }

  const db = await getDb();
  const d = parsed.data;
  const ts = nowIso();

  if (d.action === "invite_member") {
    const email = d.email.trim().toLowerCase();
    let user = await db.queryOne<{ id: string }>(
      "SELECT id FROM users WHERE email = ?",
      email
    );

    if (!user) {
      const uid = newId();
      await db.execute(
        `INSERT INTO users (id, email, password_hash, name, onboarding_completed, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)`,
        uid,
        email,
        bcrypt.hashSync("changeme123", 8),
        d.name.trim(),
        ts,
        ts
      );
      user = { id: uid };
    }

    const existingMember = await db.queryOne(
      "SELECT id FROM workspace_members WHERE workspace_id = ? AND user_id = ?",
      session.workspace.id,
      user.id
    );

    if (existingMember) {
      return NextResponse.json(
        { error: "This user is already a member of the workspace." },
        { status: 400 }
      );
    }

    await db.execute(
      `INSERT INTO workspace_members (id, workspace_id, user_id, role, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      newId(),
      session.workspace.id,
      user.id,
      d.role,
      ts
    );

    await logAudit({
      workspaceId: session.workspace.id,
      userId: session.user.id,
      action: "team.member_added",
      entityType: "workspace_member",
      entityId: user.id,
      metadata: { email, role: d.role },
    });

    return NextResponse.json({ ok: true });
  }

  if (d.action === "delete_respondent") {
    await db.execute(
      "DELETE FROM respondents WHERE id = ? AND workspace_id = ?",
      d.respondentId,
      session.workspace.id
    );

    await logAudit({
      workspaceId: session.workspace.id,
      userId: session.user.id,
      action: "respondent.deleted",
      entityType: "respondent",
      entityId: d.respondentId,
    });

    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
}
