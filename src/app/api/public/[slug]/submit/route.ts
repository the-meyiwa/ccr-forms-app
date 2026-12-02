import { NextResponse } from "next/server";
import { z } from "zod";
import { getFullProjectBySlug } from "@/lib/db/projects";
import { getDb, newId, nowIso, logAudit, type SqlParam } from "@/lib/db/sqlite";
import {
  computeVisibility,
  validateQuestionAnswer,
  type AnswerMap,
} from "@/lib/form-logic";
import { extractFindingsForSubmission } from "@/lib/ai/services/response-extraction";

const submitSchema = z.object({
  answers: z.record(z.string(), z.unknown()),
  consentGiven: z.boolean().default(true),
  respondentName: z.string().max(120).optional(),
  respondentEmail: z.string().email().optional().or(z.literal("")),
  durationSeconds: z.number().int().min(0).max(86400).optional(),
  clientSubmissionKey: z.string().max(100).optional(),
  accessCode: z.string().optional(),
});

const recentSubmissionKeys = new Map<string, string>();

export async function POST(
  req: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const full = await getFullProjectBySlug(slug);
  if (!full || full.project.status !== "published") {
    return NextResponse.json(
      { error: "This form is not currently accepting responses." },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const parsed = submitSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid submission payload" },
        { status: 400 }
      );
    }

    const data = parsed.data;

    if (data.clientSubmissionKey) {
      const existingSubId = recentSubmissionKeys.get(data.clientSubmissionKey);
      if (existingSubId) {
        return NextResponse.json({
          ok: true,
          duplicatePrevented: true,
          submissionId: existingSubId,
          confirmationMessage: full.settings.confirmation_message,
        });
      }
      // Also check durable audit_logs so idempotency survives server restarts / stateless Workers
      const dbCheck = await getDb();
      const priorAudit = await dbCheck.queryOne<{ entity_id: string }>(
        `SELECT entity_id FROM audit_logs
         WHERE workspace_id = ? AND action = 'submission.received' AND metadata_json LIKE ?
         ORDER BY created_at DESC LIMIT 1`,
        full.project.workspace_id,
        `%${data.clientSubmissionKey}%`
      );
      if (priorAudit?.entity_id) {
        recentSubmissionKeys.set(data.clientSubmissionKey, String(priorAudit.entity_id));
        return NextResponse.json({
          ok: true,
          duplicatePrevented: true,
          submissionId: String(priorAudit.entity_id),
          confirmationMessage: full.settings.confirmation_message,
        });
      }
    }

    if (full.settings.access_code && data.accessCode !== full.settings.access_code) {
      return NextResponse.json({ error: "Invalid access code." }, { status: 403 });
    }

    if (
      full.settings.deadline &&
      new Date(full.settings.deadline).getTime() < Date.now()
    ) {
      return NextResponse.json(
        { error: "Collection deadline has passed." },
        { status: 403 }
      );
    }

    const db = await getDb();
    if (full.settings.response_limit) {
      const row = await db.queryOne<{ c: number }>(
        "SELECT COUNT(*) as c FROM submissions WHERE project_id = ?",
        full.project.id
      );
      if (Number(row?.c ?? 0) >= full.settings.response_limit) {
        return NextResponse.json(
          { error: "Response limit reached." },
          { status: 403 }
        );
      }
    }

    if (full.settings.consent_required && !data.consentGiven) {
      return NextResponse.json(
        { error: "Participant consent is required before submitting." },
        { status: 400 }
      );
    }

    const answerMap = data.answers as AnswerMap;
    const { visibleQuestionIds } = computeVisibility(
      full.questions,
      full.conditionalRules,
      answerMap
    );

    const fieldErrors: Record<string, string> = {};
    let answeredCount = 0;

    for (const q of full.questions) {
      if (!visibleQuestionIds.has(q.id) || q.type === "statement") continue;
      const val = answerMap[q.id];
      const err = validateQuestionAnswer(q, val);
      if (err) fieldErrors[q.id] = err;
      const hasVal =
        val !== null &&
        val !== undefined &&
        (Array.isArray(val) ? val.length > 0 : String(val).trim() !== "");
      if (hasVal) answeredCount += 1;
    }

    if (Object.keys(fieldErrors).length > 0) {
      return NextResponse.json(
        { error: "Please fix highlighted validation errors.", fieldErrors },
        { status: 400 }
      );
    }

    if (answeredCount === 0 && full.questions.some((q) => q.type !== "statement")) {
      return NextResponse.json(
        {
          error:
            "Cannot submit an empty response. Please answer at least one question.",
        },
        { status: 400 }
      );
    }

    const ts = nowIso();
    const respondentId = newId();
    const submissionId = newId();
    const anonCode = `RESP-${Math.floor(1000 + Math.random() * 9000)}`;
    const isAnon =
      full.settings.allow_anonymous && !data.respondentEmail && !data.respondentName;

    const stmts: Array<{ sql: string; params: SqlParam[] }> = [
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
        sql: `INSERT INTO submissions (
                id, project_id, workspace_id, respondent_id, collection_mode, status,
                processing_status, duration_seconds, is_demo, submitted_at
              ) VALUES (?, ?, ?, ?, 'form', 'completed', 'pending', ?, 0, ?)`,
        params: [
          submissionId,
          full.project.id,
          full.project.workspace_id,
          respondentId,
          data.durationSeconds ?? null,
          ts,
        ],
      },
    ];

    for (const q of full.questions) {
      if (!visibleQuestionIds.has(q.id) || q.type === "statement") continue;
      const val = answerMap[q.id];
      if (val === undefined || val === null || val === "") continue;
      const rawStr = Array.isArray(val) ? val.join(", ") : String(val);
      stmts.push({
        sql: `INSERT INTO submission_answers (id, submission_id, question_id, raw_value, parsed_value_json, created_at)
              VALUES (?, ?, ?, ?, ?, ?)`,
        params: [newId(), submissionId, q.id, rawStr, JSON.stringify(val), ts],
      });
    }

    stmts.push({
      sql: "UPDATE projects SET updated_at = ? WHERE id = ?",
      params: [ts, full.project.id],
    });

    await db.batch(stmts);

    if (data.clientSubmissionKey) {
      recentSubmissionKeys.set(data.clientSubmissionKey, submissionId);
    }

    await logAudit({
      workspaceId: full.project.workspace_id,
      action: "submission.received",
      entityType: "submission",
      entityId: submissionId,
      metadata: {
        mode: "form",
        project: full.project.title,
        respondent: anonCode,
        ...(data.clientSubmissionKey ? { clientSubmissionKey: data.clientSubmissionKey } : {}),
      },
    });

    // Run extraction safely so a failed AI call never fails the saved submission
    try {
      await extractFindingsForSubmission(submissionId);
    } catch {
      // Raw submission is already durably saved
    }

    return NextResponse.json(
      {
        ok: true,
        submissionId,
        respondentCode: anonCode,
        confirmationMessage: full.settings.confirmation_message,
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Submission failed" },
      { status: 500 }
    );
  }
}
