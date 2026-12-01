import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getFullProjectBySlug } from "@/lib/db/projects";
import { getDb, newId, nowIso, logAudit } from "@/lib/db/sqlite";
import { safeJsonParse } from "@/lib/utils";
import { buildOpeningMessage, runInterviewTurn } from "@/lib/ai/services/interview";
import { extractFindingsForSubmission } from "@/lib/ai/services/response-extraction";
import { isAiConfigured } from "@/lib/ai/provider";
import type { CoverageLevel, SessionContextItem } from "@/types/domain";

const SESSION_EXPIRY_MS = 24 * 60 * 60 * 1000;

export async function GET(
  req: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const full = getFullProjectBySlug(slug);
  if (!full) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const url = new URL(req.url);
  const token = url.searchParams.get("sessionToken");
  if (!token) {
    return NextResponse.json({ error: "Missing sessionToken" }, { status: 400 });
  }

  const db = getDb();
  const sess = db
    .prepare(
      `SELECT cs.*, r.anonymous_code
       FROM collection_sessions cs
       JOIN respondents r ON r.id = cs.respondent_id
       WHERE cs.session_token = ? AND cs.project_id = ?`
    )
    .get(token, full.project.id) as Record<string, unknown> | undefined;

  if (!sess) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  // Check session expiry
  const lastActive = new Date(String(sess.last_active_at)).getTime();
  if (
    sess.status === "active" &&
    Date.now() - lastActive > SESSION_EXPIRY_MS
  ) {
    db.prepare("UPDATE collection_sessions SET status = 'expired' WHERE id = ?").run(
      String(sess.id)
    );
    return NextResponse.json(
      { error: "This interview session has expired. Please start a new session.", expired: true },
      { status: 410 }
    );
  }

  const messages = db
    .prepare(
      `SELECT id, role, content, dimension_id, is_clarification, created_at
       FROM conversation_messages
       WHERE session_id = ?
       ORDER BY created_at ASC`
    )
    .all(String(sess.id)) as Array<Record<string, unknown>>;

  return NextResponse.json({
    sessionToken: token,
    sessionId: String(sess.id),
    respondentCode: String(sess.anonymous_code),
    status: String(sess.status),
    turnCount: Number(sess.turn_count),
    maxTurns: full.settings.max_turns,
    coverage: safeJsonParse<Record<string, CoverageLevel>>(
      String(sess.coverage_json ?? "{}"),
      {}
    ),
    aiConfigured: isAiConfigured(),
    messages: messages.map((m) => ({
      id: String(m.id),
      role: String(m.role),
      content: String(m.content),
      is_clarification: Boolean(m.is_clarification),
      created_at: String(m.created_at),
    })),
  });
}

const bodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("start"),
    consentGiven: z.boolean().default(true),
    respondentName: z.string().max(120).optional(),
    respondentEmail: z.string().email().optional().or(z.literal("")),
    accessCode: z.string().optional(),
  }),
  z.object({
    action: z.literal("message"),
    sessionToken: z.string().min(8),
    content: z.string().min(1).max(4000),
  }),
  z.object({
    action: z.literal("conclude"),
    sessionToken: z.string().min(8),
  }),
]);

function finalizeConversationSubmission(params: {
  sessionId: string;
  projectId: string;
  workspaceId: string;
  projectTitle: string;
  respondentId: string;
  respondentCode: string;
  startedAt: string;
  summary?: string;
}): string {
  const db = getDb();
  const existing = db
    .prepare("SELECT id FROM submissions WHERE session_id = ?")
    .get(params.sessionId) as { id: string } | undefined;
  if (existing) return existing.id;

  const ts = nowIso();
  const subId = newId();
  const durationSeconds = Math.max(
    1,
    Math.round((Date.now() - new Date(params.startedAt).getTime()) / 1000)
  );

  db.exec("BEGIN");
  try {
    db.prepare(
      `INSERT INTO submissions (
        id, project_id, workspace_id, respondent_id, session_id, collection_mode,
        status, processing_status, duration_seconds, summary, is_demo, submitted_at
      ) VALUES (?, ?, ?, ?, ?, 'conversational', 'completed', 'pending', ?, ?, 0, ?)`
    ).run(
      subId,
      params.projectId,
      params.workspaceId,
      params.respondentId,
      params.sessionId,
      durationSeconds,
      params.summary ?? null,
      ts
    );

    db.prepare(
      `UPDATE collection_sessions SET status = 'completed', completed_at = ?, last_active_at = ? WHERE id = ?`
    ).run(ts, ts, params.sessionId);

    db.prepare(
      `UPDATE conversation_messages SET submission_id = ? WHERE session_id = ?`
    ).run(subId, params.sessionId);

    db.prepare(
      `UPDATE session_context SET submission_id = ? WHERE session_id = ?`
    ).run(subId, params.sessionId);

    db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").run(ts, params.projectId);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  logAudit({
    workspaceId: params.workspaceId,
    action: "submission.received",
    entityType: "submission",
    entityId: subId,
    metadata: {
      mode: "conversational",
      project: params.projectTitle,
      respondent: params.respondentCode,
    },
  });

  extractFindingsForSubmission(subId).catch(() => {});
  return subId;
}

export async function POST(
  req: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const full = getFullProjectBySlug(slug);
  if (!full || full.project.status !== "published") {
    return NextResponse.json(
      { error: "This study is not currently accepting responses." },
      { status: 403 }
    );
  }
  if (full.project.collection_mode === "form_only") {
    return NextResponse.json(
      { error: "Conversational collection is not enabled for this project." },
      { status: 400 }
    );
  }

  try {
    const body = await req.json();
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request" },
        { status: 400 }
      );
    }

    const db = getDb();
    const data = parsed.data;

    if (data.action === "start") {
      if (full.settings.access_code && data.accessCode !== full.settings.access_code) {
        return NextResponse.json({ error: "Invalid access code." }, { status: 403 });
      }
      if (full.settings.consent_required && !data.consentGiven) {
        return NextResponse.json(
          { error: "Consent is required to begin the interview." },
          { status: 400 }
        );
      }

      const ts = nowIso();
      const respondentId = newId();
      const sessionId = newId();
      const sessionToken = crypto.randomBytes(20).toString("hex");
      const anonCode = `RESP-${Math.floor(2000 + Math.random() * 7999)}`;
      const isAnon =
        full.settings.allow_anonymous && !data.respondentEmail && !data.respondentName;

      const initialCoverage: Record<string, CoverageLevel> = {};
      for (const dim of full.dimensions) {
        initialCoverage[dim.id] = "not_explored";
      }

      const opening = buildOpeningMessage({
        projectTitle: full.project.title,
        objectives: full.objectives,
        dimensions: full.dimensions,
        tone: full.settings.conversation_tone,
      });

      const openingMsgId = newId();

      db.exec("BEGIN");
      try {
        db.prepare(
          `INSERT INTO respondents (id, workspace_id, anonymous_code, display_name, email, is_anonymous, consent_given, consent_timestamp, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          respondentId,
          full.project.workspace_id,
          anonCode,
          isAnon ? null : data.respondentName?.trim() || null,
          isAnon ? null : data.respondentEmail?.trim() || null,
          isAnon ? 1 : 0,
          data.consentGiven ? 1 : 0,
          data.consentGiven ? ts : null,
          ts
        );

        db.prepare(
          `INSERT INTO collection_sessions (id, project_id, workspace_id, respondent_id, session_token, mode, status, turn_count, coverage_json, started_at, last_active_at)
           VALUES (?, ?, ?, ?, ?, 'conversational', 'active', 0, ?, ?, ?)`
        ).run(
          sessionId,
          full.project.id,
          full.project.workspace_id,
          respondentId,
          sessionToken,
          JSON.stringify(initialCoverage),
          ts,
          ts
        );

        db.prepare(
          `INSERT INTO conversation_messages (id, session_id, role, content, dimension_id, is_clarification, created_at)
           VALUES (?, ?, 'assistant', ?, ?, 0, ?)`
        ).run(openingMsgId, sessionId, opening.message, opening.dimensionId, ts);

        db.exec("COMMIT");
      } catch (inner) {
        db.exec("ROLLBACK");
        throw inner;
      }

      return NextResponse.json(
        {
          sessionToken,
          sessionId,
          respondentCode: anonCode,
          status: "active",
          turnCount: 0,
          maxTurns: full.settings.max_turns,
          coverage: initialCoverage,
          aiConfigured: isAiConfigured(),
          messages: [
            {
              id: openingMsgId,
              role: "assistant",
              content: opening.message,
              is_clarification: false,
              created_at: ts,
            },
          ],
        },
        { status: 201 }
      );
    }

    // Load active session
    const sess = db
      .prepare(
        `SELECT cs.*, r.anonymous_code
         FROM collection_sessions cs
         JOIN respondents r ON r.id = cs.respondent_id
         WHERE cs.session_token = ? AND cs.project_id = ?`
      )
      .get(data.sessionToken, full.project.id) as Record<string, unknown> | undefined;

    if (!sess) {
      return NextResponse.json({ error: "Session not found." }, { status: 404 });
    }
    if (sess.status !== "active") {
      return NextResponse.json(
        { error: "This interview session is already closed.", status: sess.status },
        { status: 400 }
      );
    }

    const sessionId = String(sess.id);

    if (data.action === "conclude") {
      const subId = finalizeConversationSubmission({
        sessionId,
        projectId: full.project.id,
        workspaceId: full.project.workspace_id,
        projectTitle: full.project.title,
        respondentId: String(sess.respondent_id),
        respondentCode: String(sess.anonymous_code),
        startedAt: String(sess.started_at),
      });
      return NextResponse.json({
        ok: true,
        status: "completed",
        submissionId: subId,
        respondentCode: String(sess.anonymous_code),
        confirmationMessage: full.settings.confirmation_message,
      });
    }

    // action === "message"
    const cleanText = data.content.trim();
    if (!cleanText) {
      return NextResponse.json({ error: "Message cannot be empty." }, { status: 400 });
    }

    // Persist respondent's verbatim message FIRST before any AI call
    const respMsgId = newId();
    const ts = nowIso();
    const nextTurnCount = Number(sess.turn_count) + 1;

    db.prepare(
      `INSERT INTO conversation_messages (id, session_id, role, content, is_clarification, created_at)
       VALUES (?, ?, 'respondent', ?, 0, ?)`
    ).run(respMsgId, sessionId, cleanText, ts);

    db.prepare(
      `UPDATE collection_sessions SET turn_count = ?, last_active_at = ? WHERE id = ?`
    ).run(nextTurnCount, ts, sessionId);

    // Load compact session state for contextual questioning
    const existingContext = (
      db
        .prepare("SELECT * FROM session_context WHERE session_id = ? ORDER BY created_at ASC")
        .all(sessionId) as Array<Record<string, unknown>>
    ).map((c) => ({
      id: String(c.id),
      session_id: String(c.session_id),
      submission_id: c.submission_id ? String(c.submission_id) : null,
      category: c.category as SessionContextItem["category"],
      description: String(c.description),
      evidence_message_id: c.evidence_message_id ? String(c.evidence_message_id) : null,
      evidence_quote: String(c.evidence_quote ?? ""),
      provenance_type: c.provenance_type as SessionContextItem["provenance_type"],
      confidence: c.confidence as SessionContextItem["confidence"],
      dimension_id: c.dimension_id ? String(c.dimension_id) : null,
      created_at: String(c.created_at),
    }));

    const recentMsgs = (
      db
        .prepare(
          `SELECT role, content FROM conversation_messages WHERE session_id = ? ORDER BY created_at DESC LIMIT 8`
        )
        .all(sessionId) as Array<Record<string, unknown>>
    )
      .reverse()
      .map((m) => ({ role: String(m.role), content: String(m.content) }));

    const currentCoverage = safeJsonParse<Record<string, CoverageLevel>>(
      String(sess.coverage_json ?? "{}"),
      {}
    );

    const turnResult = await runInterviewTurn({
      projectTitle: full.project.title,
      projectDescription: full.project.description,
      settings: full.settings,
      objectives: full.objectives,
      dimensions: full.dimensions,
      existingContext,
      currentCoverage,
      recentMessages: recentMsgs,
      latestRespondentMessage: cleanText,
      turnCount: nextTurnCount,
    });

    const aiMsgId = newId();
    const aiTs = nowIso();
    const mergedCoverage = { ...currentCoverage, ...turnResult.coverage_updates };

    db.prepare(
      `INSERT INTO conversation_messages (id, session_id, role, content, dimension_id, is_clarification, created_at)
       VALUES (?, ?, 'assistant', ?, ?, ?, ?)`
    ).run(
      aiMsgId,
      sessionId,
      turnResult.assistant_message,
      turnResult.target_dimension_id ?? null,
      turnResult.is_clarification ? 1 : 0,
      aiTs
    );

    const insCtx = db.prepare(
      `INSERT INTO session_context (
        id, session_id, category, description, evidence_message_id, evidence_quote,
        provenance_type, confidence, dimension_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const item of turnResult.context_additions) {
      insCtx.run(
        newId(),
        sessionId,
        item.category,
        item.description,
        respMsgId,
        item.evidence_quote,
        item.provenance_type,
        item.confidence,
        item.dimension_id ?? null,
        aiTs
      );
    }

    db.prepare(
      `UPDATE collection_sessions SET coverage_json = ?, last_active_at = ? WHERE id = ?`
    ).run(JSON.stringify(mergedCoverage), aiTs, sessionId);

    let submissionId: string | null = null;
    if (turnResult.should_conclude) {
      submissionId = finalizeConversationSubmission({
        sessionId,
        projectId: full.project.id,
        workspaceId: full.project.workspace_id,
        projectTitle: full.project.title,
        respondentId: String(sess.respondent_id),
        respondentCode: String(sess.anonymous_code),
        startedAt: String(sess.started_at),
        summary: turnResult.session_summary,
      });
    }

    return NextResponse.json({
      respondentMessage: {
        id: respMsgId,
        role: "respondent",
        content: cleanText,
        is_clarification: false,
        created_at: ts,
      },
      assistantMessage: {
        id: aiMsgId,
        role: "assistant",
        content: turnResult.assistant_message,
        is_clarification: turnResult.is_clarification,
        created_at: aiTs,
      },
      coverage: mergedCoverage,
      turnCount: nextTurnCount,
      maxTurns: full.settings.max_turns,
      status: turnResult.should_conclude ? "completed" : "active",
      submissionId,
      respondentCode: String(sess.anonymous_code),
      confirmationMessage: turnResult.should_conclude
        ? full.settings.confirmation_message
        : undefined,
      simulated: turnResult.simulated,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Conversation error" },
      { status: 500 }
    );
  }
}
