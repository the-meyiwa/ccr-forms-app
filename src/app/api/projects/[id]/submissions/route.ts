import { NextResponse } from "next/server";
import { getAuthSession } from "@/lib/auth";
import { getDb } from "@/lib/db/sqlite";
import { getFullProject } from "@/lib/db/projects";
import { escapeCsvCell, safeJsonParse } from "@/lib/utils";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  const full = getFullProject(id, session.workspace.id);
  if (!full) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const db = getDb();
  const url = new URL(req.url);
  const submissionId = url.searchParams.get("submissionId");
  const format = url.searchParams.get("format");

  // Single submission detail inspection
  if (submissionId) {
    const sub = db
      .prepare(
        `SELECT s.*, r.anonymous_code, r.display_name, r.email, r.is_anonymous, r.consent_given, r.consent_timestamp
         FROM submissions s
         JOIN respondents r ON r.id = s.respondent_id
         WHERE s.id = ? AND s.project_id = ? AND s.workspace_id = ?`
      )
      .get(submissionId, id, session.workspace.id) as Record<string, unknown> | undefined;

    if (!sub) {
      return NextResponse.json({ error: "Submission not found" }, { status: 404 });
    }

    const answers = db
      .prepare(
        `SELECT sa.*, q.title as question_title, q.type as question_type
         FROM submission_answers sa
         JOIN questions q ON q.id = sa.question_id
         WHERE sa.submission_id = ?
         ORDER BY q.order_index ASC`
      )
      .all(submissionId) as Array<Record<string, unknown>>;

    const messages = sub.session_id
      ? (db
          .prepare(
            `SELECT * FROM conversation_messages WHERE session_id = ? ORDER BY created_at ASC`
          )
          .all(String(sub.session_id)) as Array<Record<string, unknown>>)
      : [];

    const sessionContext = sub.session_id
      ? (db
          .prepare(
            `SELECT * FROM session_context WHERE session_id = ? ORDER BY created_at ASC`
          )
          .all(String(sub.session_id)) as Array<Record<string, unknown>>)
      : [];

    const findings = db
      .prepare(
        `SELECT * FROM extracted_findings WHERE submission_id = ? ORDER BY created_at ASC`
      )
      .all(submissionId) as Array<Record<string, unknown>>;

    return NextResponse.json({
      submission: {
        id: String(sub.id),
        project_id: String(sub.project_id),
        collection_mode: String(sub.collection_mode),
        status: String(sub.status),
        processing_status: String(sub.processing_status),
        duration_seconds: sub.duration_seconds ? Number(sub.duration_seconds) : null,
        summary: sub.summary ? String(sub.summary) : null,
        categories: safeJsonParse<string[]>(String(sub.categories_json ?? "[]"), []),
        is_demo: Boolean(sub.is_demo),
        submitted_at: String(sub.submitted_at),
        respondent_code: String(sub.anonymous_code),
        respondent_name: sub.is_anonymous ? null : (sub.display_name ? String(sub.display_name) : null),
        consent_given: Boolean(sub.consent_given),
      },
      answers: answers.map((a) => ({
        id: String(a.id),
        question_id: String(a.question_id),
        question_title: String(a.question_title),
        question_type: String(a.question_type),
        raw_value: String(a.raw_value),
      })),
      messages: messages.map((m) => ({
        id: String(m.id),
        role: String(m.role),
        content: String(m.content),
        is_clarification: Boolean(m.is_clarification),
        created_at: String(m.created_at),
      })),
      sessionContext: sessionContext.map((c) => ({
        id: String(c.id),
        category: String(c.category),
        description: String(c.description),
        evidence_quote: String(c.evidence_quote ?? ""),
        provenance_type: String(c.provenance_type),
        confidence: String(c.confidence),
        created_at: String(c.created_at),
      })),
      findings: findings.map((f) => ({
        id: String(f.id),
        finding_type: String(f.finding_type),
        content: String(f.content),
        normalized_category: String(f.normalized_category),
        evidence_quote: String(f.evidence_quote),
        source_type: String(f.source_type),
        confidence: String(f.confidence),
      })),
    });
  }

  // List all submissions
  const rows = db
    .prepare(
      `SELECT s.*, r.anonymous_code, r.display_name, r.is_anonymous
       FROM submissions s
       JOIN respondents r ON r.id = s.respondent_id
       WHERE s.project_id = ? AND s.workspace_id = ?
       ORDER BY s.submitted_at DESC`
    )
    .all(id, session.workspace.id) as Array<Record<string, unknown>>;

  // CSV Dataset Export
  if (format === "csv") {
    const qCols = full.questions.filter((q) => q.type !== "statement");
    const headers = [
      "submission_id",
      "respondent_code",
      "collection_mode",
      "status",
      "processing_status",
      "is_sample_data",
      "submitted_at",
      "duration_seconds",
      "ai_summary",
      ...qCols.map((q) => q.title),
      "conversation_transcript",
    ];

    const lines = [headers.map(escapeCsvCell).join(",")];

    for (const r of rows) {
      const subId = String(r.id);
      const ansRows = db
        .prepare("SELECT question_id, raw_value FROM submission_answers WHERE submission_id = ?")
        .all(subId) as Array<{ question_id: string; raw_value: string }>;
      const ansMap = new Map(ansRows.map((a) => [a.question_id, a.raw_value]));

      let transcript = "";
      if (r.session_id) {
        const msgs = db
          .prepare(
            "SELECT role, content FROM conversation_messages WHERE session_id = ? ORDER BY created_at ASC"
          )
          .all(String(r.session_id)) as Array<{ role: string; content: string }>;
        transcript = msgs.map((m) => `[${m.role.toUpperCase()}]: ${m.content}`).join(" | ");
      }

      const rowCells = [
        subId,
        r.anonymous_code,
        r.collection_mode,
        r.status,
        r.processing_status,
        r.is_demo ? "yes" : "no",
        r.submitted_at,
        r.duration_seconds ?? "",
        r.summary ?? "",
        ...qCols.map((q) => ansMap.get(q.id) ?? ""),
        transcript,
      ];
      lines.push(rowCells.map(escapeCsvCell).join(","));
    }

    return new NextResponse(lines.join("\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${full.project.slug}-dataset.csv"`,
      },
    });
  }

  return NextResponse.json({
    submissions: rows.map((r) => ({
      id: String(r.id),
      project_id: String(r.project_id),
      session_id: r.session_id ? String(r.session_id) : null,
      collection_mode: String(r.collection_mode),
      status: String(r.status),
      processing_status: String(r.processing_status),
      duration_seconds: r.duration_seconds ? Number(r.duration_seconds) : null,
      summary: r.summary ? String(r.summary) : null,
      categories: safeJsonParse<string[]>(String(r.categories_json ?? "[]"), []),
      is_demo: Boolean(r.is_demo),
      submitted_at: String(r.submitted_at),
      respondent_code: String(r.anonymous_code),
      respondent_name: r.is_anonymous ? null : (r.display_name ? String(r.display_name) : null),
    })),
  });
}
