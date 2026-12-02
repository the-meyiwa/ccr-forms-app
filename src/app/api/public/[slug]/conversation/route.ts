import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getFullProjectBySlug } from "@/lib/db/projects";
import { getDb, newId, nowIso, logAudit, type SqlParam } from "@/lib/db/sqlite";
import { safeJsonParse } from "@/lib/utils";
import { buildOpeningMessage, runInterviewTurn } from "@/lib/ai/services/interview";
import { extractFindingsForSubmission } from "@/lib/ai/services/response-extraction";
import { isAiConfigured } from "@/lib/ai/provider";
import type {
  CoverageLevel,
  InterviewLifecycleState,
  SessionContextItem,
} from "@/types/domain";

const SESSION_EXPIRY_MS = 24 * 60 * 60 * 1000;

// Idempotency cache for clientMessageKey retries during transient network drops
const processedMessageKeys = new Map<
  string,
  { createdAt: number; payload: Record<string, unknown> }
>();

function pruneMessageKeys() {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [k, v] of processedMessageKeys.entries()) {
    if (v.createdAt < cutoff) processedMessageKeys.delete(k);
  }
}

export async function GET(
  req: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const full = await getFullProjectBySlug(slug);
  if (!full) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const url = new URL(req.url);
  const token = url.searchParams.get("sessionToken");
  if (!token) {
    return NextResponse.json({ error: "Missing sessionToken" }, { status: 400 });
  }

  const db = await getDb();
  const sess = await db.queryOne(
    `SELECT cs.*, r.anonymous_code
     FROM collection_sessions cs
     JOIN respondents r ON r.id = cs.respondent_id
     WHERE cs.session_token = ? AND cs.project_id = ?`,
    token,
    full.project.id
  );

  if (!sess) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  const lastActive = new Date(String(sess.last_active_at)).getTime();
  const rawStatus = String(sess.status);
  if (
    (rawStatus === "active" || rawStatus === "awaiting_response" || rawStatus === "interrupted") &&
    Date.now() - lastActive > SESSION_EXPIRY_MS
  ) {
    await db.execute(
      "UPDATE collection_sessions SET status = 'expired' WHERE id = ?",
      String(sess.id)
    );
    return NextResponse.json(
      {
        error: "This interview session has expired. Please start a new session.",
        expired: true,
      },
      { status: 410 }
    );
  }

  const messages = await db.queryAll(
    `SELECT id, role, content, dimension_id, is_clarification, created_at
     FROM conversation_messages
     WHERE session_id = ?
     ORDER BY created_at ASC`,
    String(sess.id)
  );

  const respondentTurnCount = messages.filter((m) => String(m.role) === "respondent").length;
  const aiTurnCount = messages.filter((m) => String(m.role) === "assistant").length;

  return NextResponse.json({
    sessionToken: token,
    sessionId: String(sess.id),
    respondentCode: String(sess.anonymous_code),
    status: rawStatus === "completed" ? "completed" : rawStatus === "interrupted" ? "interrupted" : "active",
    lifecycleState: (rawStatus as InterviewLifecycleState) || "awaiting_response",
    turnCount: respondentTurnCount,
    respondentTurnCount,
    aiTurnCount,
    maxTurns: full.settings.max_turns,
    coverage: safeJsonParse<Record<string, CoverageLevel>>(
      String(sess.coverage_json ?? "{}"),
      {}
    ),
    aiConfigured: await isAiConfigured(),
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
    clientMessageKey: z.string().max(100).optional(),
  }),
  z.object({
    action: z.literal("conclude"),
    sessionToken: z.string().min(8),
  }),
  z.object({
    action: z.literal("interrupt"),
    sessionToken: z.string().min(8),
  }),
  z.object({
    action: z.literal("resume"),
    sessionToken: z.string().min(8),
  }),
]);

async function finalizeConversationSubmission(params: {
  sessionId: string;
  projectId: string;
  workspaceId: string;
  projectTitle: string;
  respondentId: string;
  respondentCode: string;
  startedAt: string;
  summary?: string;
}): Promise<string> {
  const db = await getDb();
  const existing = await db.queryOne<{ id: string }>(
    "SELECT id FROM submissions WHERE session_id = ?",
    params.sessionId
  );
  if (existing) return existing.id;

  const ts = nowIso();
  const subId = newId();
  const durationSeconds = Math.max(
    1,
    Math.round((Date.now() - new Date(params.startedAt).getTime()) / 1000)
  );

  await db.batch([
    {
      sql: `UPDATE collection_sessions SET status = 'completing', last_active_at = ? WHERE id = ?`,
      params: [ts, params.sessionId],
    },
    {
      sql: `INSERT INTO submissions (
              id, project_id, workspace_id, respondent_id, session_id, collection_mode,
              status, processing_status, duration_seconds, summary, is_demo, submitted_at
            ) VALUES (?, ?, ?, ?, ?, 'conversational', 'completed', 'pending', ?, ?, 0, ?)`,
      params: [
        subId,
        params.projectId,
        params.workspaceId,
        params.respondentId,
        params.sessionId,
        durationSeconds,
        params.summary ?? null,
        ts,
      ],
    },
    {
      sql: `UPDATE collection_sessions SET status = 'completed', completed_at = ?, last_active_at = ? WHERE id = ?`,
      params: [ts, ts, params.sessionId],
    },
    {
      sql: `UPDATE conversation_messages SET submission_id = ? WHERE session_id = ?`,
      params: [subId, params.sessionId],
    },
    {
      sql: `UPDATE session_context SET submission_id = ? WHERE session_id = ?`,
      params: [subId, params.sessionId],
    },
    {
      sql: "UPDATE projects SET updated_at = ? WHERE id = ?",
      params: [ts, params.projectId],
    },
  ]);

  await logAudit({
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

  try {
    await extractFindingsForSubmission(subId);
  } catch {
    // Raw transcript and submission remain intact; processing stays pending/failed for safe retry
  }

  return subId;
}

export async function POST(
  req: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const full = await getFullProjectBySlug(slug);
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

    const db = await getDb();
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
        full.settings.allow_anonymous &&
        !data.respondentEmail &&
        !data.respondentName;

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

      await db.batch([
        {
          sql: `INSERT INTO respondents (id, workspace_id, anonymous_code, display_name, email, is_anonymous, consent_given, consent_timestamp, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          params: [
            respondentId,
            full.project.workspace_id,
            anonCode,
            isAnon ? null : data.respondentName?.trim() || null,
            isAnon ? null : data.respondentEmail?.trim() || null,
            isAnon ? 1 : 0,
            data.consentGiven ? 1 : 0,
            data.consentGiven ? ts : null,
            ts,
          ],
        },
        {
          sql: `INSERT INTO collection_sessions (id, project_id, workspace_id, respondent_id, session_token, mode, status, turn_count, coverage_json, started_at, last_active_at)
                VALUES (?, ?, ?, ?, ?, 'conversational', 'awaiting_response', 0, ?, ?, ?)`,
          params: [
            sessionId,
            full.project.id,
            full.project.workspace_id,
            respondentId,
            sessionToken,
            JSON.stringify(initialCoverage),
            ts,
            ts,
          ],
        },
        {
          sql: `INSERT INTO conversation_messages (id, session_id, role, content, dimension_id, is_clarification, created_at)
                VALUES (?, ?, 'assistant', ?, ?, 0, ?)`,
          params: [openingMsgId, sessionId, opening.message, opening.dimensionId, ts],
        },
      ]);

      return NextResponse.json(
        {
          sessionToken,
          sessionId,
          respondentCode: anonCode,
          status: "active",
          lifecycleState: "awaiting_response" as InterviewLifecycleState,
          turnCount: 0,
          respondentTurnCount: 0,
          aiTurnCount: 1,
          maxTurns: full.settings.max_turns,
          coverage: initialCoverage,
          aiConfigured: await isAiConfigured(),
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

    const sess = await db.queryOne(
      `SELECT cs.*, r.anonymous_code
       FROM collection_sessions cs
       JOIN respondents r ON r.id = cs.respondent_id
       WHERE cs.session_token = ? AND cs.project_id = ?`,
      data.sessionToken,
      full.project.id
    );

    if (!sess) {
      return NextResponse.json({ error: "Session not found." }, { status: 404 });
    }

    const sessionId = String(sess.id);
    const currentStatus = String(sess.status);

    // Pause/Exit without misleadingly marking completed
    if (data.action === "interrupt") {
      if (currentStatus === "completed") {
        return NextResponse.json({ ok: true, status: "completed", lifecycleState: "completed" });
      }
      await db.execute(
        "UPDATE collection_sessions SET status = 'interrupted', last_active_at = ? WHERE id = ?",
        nowIso(),
        sessionId
      );
      return NextResponse.json({
        ok: true,
        status: "interrupted",
        lifecycleState: "interrupted" as InterviewLifecycleState,
        respondentCode: String(sess.anonymous_code),
      });
    }

    if (data.action === "resume") {
      if (currentStatus === "completed" || currentStatus === "expired") {
        return NextResponse.json(
          { error: "This interview session is already closed.", status: currentStatus },
          { status: 400 }
        );
      }
      await db.execute(
        "UPDATE collection_sessions SET status = 'awaiting_response', last_active_at = ? WHERE id = ?",
        nowIso(),
        sessionId
      );
      return NextResponse.json({
        ok: true,
        status: "active",
        lifecycleState: "awaiting_response" as InterviewLifecycleState,
      });
    }

    if (currentStatus === "completed" || currentStatus === "expired") {
      return NextResponse.json(
        { error: "This interview session is already closed.", status: currentStatus },
        { status: 400 }
      );
    }

    if (data.action === "conclude") {
      const subId = await finalizeConversationSubmission({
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
        lifecycleState: "completed" as InterviewLifecycleState,
        submissionId: subId,
        respondentCode: String(sess.anonymous_code),
        confirmationMessage: full.settings.confirmation_message,
      });
    }

    // Idempotency guard for message retries on flaky mobile networks
    if (data.clientMessageKey) {
      pruneMessageKeys();
      const cacheKey = `${sessionId}:${data.clientMessageKey}`;
      const cached = processedMessageKeys.get(cacheKey);
      if (cached) {
        return NextResponse.json({ ...cached.payload, duplicatePrevented: true });
      }
    }

    const cleanText = data.content.trim();
    if (!cleanText) {
      return NextResponse.json(
        { error: "Message cannot be empty." },
        { status: 400 }
      );
    }

    // Count respondent turns and AI turns separately from the transcript
    const turnCounts = await db.queryAll(
      "SELECT role, COUNT(*) as c FROM conversation_messages WHERE session_id = ? GROUP BY role",
      sessionId
    );
    const prevRespondentTurns = Number(
      turnCounts.find((r) => String(r.role) === "respondent")?.c ?? sess.turn_count ?? 0
    );
    const prevAiTurns = Number(
      turnCounts.find((r) => String(r.role) === "assistant")?.c ?? 1
    );

    const respMsgId = newId();
    const ts = nowIso();
    const nextRespondentTurnCount = prevRespondentTurns + 1;

    // 1. Persist respondent message immutably & transition lifecycle to evaluating_response
    await db.batch([
      {
        sql: `INSERT INTO conversation_messages (id, session_id, role, content, is_clarification, created_at)
              VALUES (?, ?, 'respondent', ?, 0, ?)`,
        params: [respMsgId, sessionId, cleanText, ts],
      },
      {
        sql: `UPDATE collection_sessions SET status = 'evaluating_response', turn_count = ?, last_active_at = ? WHERE id = ?`,
        params: [nextRespondentTurnCount, ts, sessionId],
      },
    ]);

    const existingContext = (
      await db.queryAll(
        "SELECT * FROM session_context WHERE session_id = ? ORDER BY created_at ASC",
        sessionId
      )
    ).map((c) => ({
      id: String(c.id),
      session_id: String(c.session_id),
      submission_id: c.submission_id ? String(c.submission_id) : null,
      category: c.category as SessionContextItem["category"],
      description: String(c.description),
      evidence_message_id: c.evidence_message_id
        ? String(c.evidence_message_id)
        : null,
      evidence_quote: String(c.evidence_quote ?? ""),
      provenance_type: c.provenance_type as SessionContextItem["provenance_type"],
      confidence: c.confidence as SessionContextItem["confidence"],
      dimension_id: c.dimension_id ? String(c.dimension_id) : null,
      created_at: String(c.created_at),
    }));

    const recentMsgs = (
      await db.queryAll(
        `SELECT role, content, is_clarification FROM conversation_messages WHERE session_id = ? ORDER BY created_at DESC LIMIT 8`,
        sessionId
      )
    )
      .reverse()
      .map((m) => ({
        role: String(m.role),
        content: String(m.content),
        is_clarification: Boolean(m.is_clarification),
      }));

    const currentCoverage = safeJsonParse<Record<string, CoverageLevel>>(
      String(sess.coverage_json ?? "{}"),
      {}
    );

    // 2. Process final/next response and evaluate completion cleanly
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
      respondentTurnCount: nextRespondentTurnCount,
      aiTurnCount: prevAiTurns,
    });

    const aiMsgId = newId();
    const aiTs = nowIso();
    const mergedCoverage = { ...currentCoverage, ...turnResult.coverage_updates };
    const nextAiTurnCount = prevAiTurns + 1;
    const nextLifecycle: InterviewLifecycleState = turnResult.should_conclude
      ? "completing"
      : "awaiting_response";

    // 3. Persist AI message, grounded context additions, and coverage updates
    const afterStmts: Array<{ sql: string; params: SqlParam[] }> = [
      {
        sql: `INSERT INTO conversation_messages (id, session_id, role, content, dimension_id, is_clarification, created_at)
              VALUES (?, ?, 'assistant', ?, ?, ?, ?)`,
        params: [
          aiMsgId,
          sessionId,
          turnResult.assistant_message,
          turnResult.target_dimension_id ?? null,
          turnResult.is_clarification ? 1 : 0,
          aiTs,
        ],
      },
      ...turnResult.context_additions.map((item) => ({
        sql: `INSERT INTO session_context (
                id, session_id, category, description, evidence_message_id, evidence_quote,
                provenance_type, confidence, dimension_id, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          newId(),
          sessionId,
          item.category,
          item.description,
          respMsgId,
          item.evidence_quote,
          item.provenance_type,
          item.confidence,
          item.dimension_id ?? null,
          aiTs,
        ] as SqlParam[],
      })),
      {
        sql: `UPDATE collection_sessions SET status = ?, coverage_json = ?, last_active_at = ? WHERE id = ?`,
        params: [nextLifecycle, JSON.stringify(mergedCoverage), aiTs, sessionId],
      },
    ];

    await db.batch(afterStmts);

    // 4. Finalize submission only AFTER final message & context are persisted with NO unanswered question
    let submissionId: string | null = null;
    if (turnResult.should_conclude) {
      submissionId = await finalizeConversationSubmission({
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

    const responsePayload = {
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
      turnCount: nextRespondentTurnCount,
      respondentTurnCount: nextRespondentTurnCount,
      aiTurnCount: nextAiTurnCount,
      maxTurns: full.settings.max_turns,
      status: turnResult.should_conclude ? "completed" : "active",
      lifecycleState: turnResult.should_conclude ? "completed" : "awaiting_response",
      decision: turnResult.decision,
      submissionId,
      respondentCode: String(sess.anonymous_code),
      confirmationMessage: turnResult.should_conclude
        ? full.settings.confirmation_message
        : undefined,
      simulated: turnResult.simulated,
    };

    if (data.clientMessageKey) {
      processedMessageKeys.set(`${sessionId}:${data.clientMessageKey}`, {
        createdAt: Date.now(),
        payload: responsePayload,
      });
    }

    return NextResponse.json(responsePayload);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Conversation error" },
      { status: 500 }
    );
  }
}
