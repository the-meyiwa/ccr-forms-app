import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { generateUniqueHandle, getAuthSession } from "@/lib/auth";
import { getDb, newId, nowIso, logAudit } from "@/lib/db/sqlite";
import { getAiConfig, getAiUsageSummary, getRecentAiUsage } from "@/lib/ai/provider";
import { isSupabaseConfigured } from "@/lib/supabase/server";
import { getCloudflareEnv } from "@/lib/cloudflare-env";
import { safeJsonParse } from "@/lib/utils";
import { getServerPerfSummary } from "@/lib/server-perf";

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
    const [rows, projectSummaries] = await Promise.all([
      db.queryAll(
        `SELECT i.*, p.title as project_title
         FROM ai_insights i
         JOIN projects p ON p.id = i.project_id
         WHERE i.workspace_id = ?
         ORDER BY i.created_at DESC
         LIMIT 50`,
        wsId
      ),
      db.queryAll(
        `SELECT p.id, p.title, p.status,
                (SELECT COUNT(*) FROM submissions s WHERE s.project_id = p.id) as responses,
                (SELECT COUNT(*) FROM themes t WHERE t.project_id = p.id AND t.is_excluded = 0) as themes,
                (SELECT COUNT(*) FROM ai_insights i WHERE i.project_id = p.id) as insights
         FROM projects p
         WHERE p.workspace_id = ?
         ORDER BY p.updated_at DESC`,
        wsId
      ),
    ]);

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
    const [members, auditRows] = await Promise.all([
      db.queryAll(
        `SELECT wm.*, u.name as user_name, u.email as user_email, u.handle as user_handle, u.affiliation as user_affiliation
         FROM workspace_members wm
         JOIN users u ON u.id = wm.user_id
         WHERE wm.workspace_id = ?
         ORDER BY wm.created_at ASC`,
        wsId
      ),
      db.queryAll(
        `SELECT a.*, u.name as user_name
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.user_id
         WHERE a.workspace_id = ?
         ORDER BY a.created_at DESC
         LIMIT 30`,
        wsId
      ),
    ]);

    const auditLogs = auditRows.map((a) => ({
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

    return NextResponse.json({
      members,
      auditLogs,
      currentUserRole: session.role,
      currentUserId: session.user.id,
    });
  }

  if (view === "integrations") {
    const [ai, cfEnv, supabaseConfigured] = await Promise.all([
      getAiConfig(),
      getCloudflareEnv(),
      isSupabaseConfigured(),
    ]);
    return NextResponse.json({
      ai: {
        configured: ai.configured,
        mode: ai.mode,
        baseUrl: ai.baseUrl,
        model: ai.model,
        timeoutMs: ai.timeoutMs,
        maxRetries: ai.maxRetries,
        fallbackEnabled: ai.fallbackEnabled,
        escalationEnabled: ai.escalationEnabled,
        crossValidationEnabled: ai.crossValidationEnabled,
        providers: ai.providers,
        routing: ai.routing,
        errors: ai.errors,
        warnings: ai.warnings,
      },
      supabase: {
        configured: supabaseConfigured,
        localFallback:
          db.driver === "d1"
            ? "Cloudflare D1 (ccr-forms-db)"
            : "Local SQLite (data/ccr-forms.db)",
      },
      cloudflare: {
        d1Active: db.driver === "d1",
        r2Active: Boolean(cfEnv?.UPLOADS),
      },
      aiUsageSummary: getAiUsageSummary(),
      usageSummary: getAiUsageSummary(),
      recentUsage: getRecentAiUsage(),
      serverPerf: getServerPerfSummary(),
    });
  }

  return NextResponse.json({ workspace: session.workspace, user: session.user });
}

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("invite_member"),
    name: z.string().min(2).optional(),
    email: z.string().email().optional(),
    handle: z.string().min(2).optional(),
    role: z.enum(["admin", "researcher", "analyst", "viewer"]),
  }),
  z.object({
    action: z.literal("update_member_role"),
    memberId: z.string().min(1),
    role: z.enum(["admin", "researcher", "analyst", "viewer"]),
  }),
  z.object({
    action: z.literal("remove_member"),
    memberId: z.string().min(1),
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
    if (session.role !== "owner" && session.role !== "admin") {
      return NextResponse.json(
        { error: "Only workspace owners or admins can add collaborators." },
        { status: 403 }
      );
    }

    let user: { id: string; email: string; name: string } | undefined;
    if (d.handle) {
      const cleanHandle = d.handle.replace(/^@/, "").trim().toLowerCase();
      user = await db.queryOne<{ id: string; email: string; name: string }>(
        "SELECT id, email, name FROM users WHERE handle = ?",
        cleanHandle
      );
      if (!user) {
        return NextResponse.json(
          { error: `No researcher found with handle @${cleanHandle}.` },
          { status: 404 }
        );
      }
    } else if (d.email) {
      const email = d.email.trim().toLowerCase();
      user = await db.queryOne<{ id: string; email: string; name: string }>(
        "SELECT id, email, name FROM users WHERE email = ?",
        email
      );

      if (!user) {
        if (!d.name || d.name.trim().length < 2) {
          return NextResponse.json(
            {
              error:
                "No existing account matches this email. Provide their full name to create an invited researcher record.",
            },
            { status: 400 }
          );
        }
        const uid = newId();
        const handle = await generateUniqueHandle(db, d.name.trim());
        // Generate cryptographically random initial secret (never a weak hardcoded password)
        const randomPassword = crypto.randomBytes(24).toString("hex");
        await db.execute(
          `INSERT INTO users (id, email, password_hash, name, handle, bio, affiliation, research_interests, is_public, onboarding_completed, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, '', '', '', 1, 1, ?, ?)`,
          uid,
          email,
          bcrypt.hashSync(randomPassword, 10),
          d.name.trim(),
          handle,
          ts,
          ts
        );
        user = { id: uid, email, name: d.name.trim() };
      }
    } else {
      return NextResponse.json(
        { error: "Provide an email address or researcher @handle." },
        { status: 400 }
      );
    }

    const existingMember = await db.queryOne(
      "SELECT id FROM workspace_members WHERE workspace_id = ? AND user_id = ?",
      session.workspace.id,
      user.id
    );

    if (existingMember) {
      return NextResponse.json(
        { error: "This researcher is already a member of the workspace." },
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
      metadata: { name: user.name, role: d.role },
    });

    return NextResponse.json({ ok: true });
  }

  if (d.action === "update_member_role") {
    if (session.role !== "owner" && session.role !== "admin") {
      return NextResponse.json(
        { error: "Only workspace owners or admins can change roles." },
        { status: 403 }
      );
    }
    const target = await db.queryOne<{ id: string; role: string; user_id: string }>(
      "SELECT id, role, user_id FROM workspace_members WHERE id = ? AND workspace_id = ?",
      d.memberId,
      session.workspace.id
    );
    if (!target) {
      return NextResponse.json({ error: "Member not found" }, { status: 404 });
    }
    if (target.role === "owner") {
      return NextResponse.json(
        { error: "Workspace owner role cannot be downgraded." },
        { status: 400 }
      );
    }
    await db.execute(
      "UPDATE workspace_members SET role = ? WHERE id = ?",
      d.role,
      d.memberId
    );
    await logAudit({
      workspaceId: session.workspace.id,
      userId: session.user.id,
      action: "team.role_updated",
      entityType: "workspace_member",
      entityId: target.user_id,
      metadata: { role: d.role },
    });
    return NextResponse.json({ ok: true });
  }

  if (d.action === "remove_member") {
    if (session.role !== "owner" && session.role !== "admin") {
      return NextResponse.json(
        { error: "Only workspace owners or admins can remove members." },
        { status: 403 }
      );
    }
    const target = await db.queryOne<{ id: string; role: string; user_id: string }>(
      "SELECT id, role, user_id FROM workspace_members WHERE id = ? AND workspace_id = ?",
      d.memberId,
      session.workspace.id
    );
    if (!target) {
      return NextResponse.json({ error: "Member not found" }, { status: 404 });
    }
    if (target.role === "owner") {
      return NextResponse.json(
        { error: "Cannot remove the workspace owner." },
        { status: 400 }
      );
    }
    await db.execute("DELETE FROM workspace_members WHERE id = ?", d.memberId);
    await logAudit({
      workspaceId: session.workspace.id,
      userId: session.user.id,
      action: "team.member_removed",
      entityType: "workspace_member",
      entityId: target.user_id,
    });
    return NextResponse.json({ ok: true });
  }

  if (d.action === "delete_respondent") {
    if (session.role === "viewer") {
      return NextResponse.json(
        { error: "Viewers cannot delete respondent records." },
        { status: 403 }
      );
    }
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
