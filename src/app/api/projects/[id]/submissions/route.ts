import { NextResponse } from "next/server";
import { getAuthSession } from "@/lib/auth";
import { getDb } from "@/lib/db/sqlite";
import { getFullProject } from "@/lib/db/projects";
import { escapeCsvCell, safeJsonParse } from "@/lib/utils";
import { buildXlsxBytes } from "@/lib/export-ooxml";
import { buildServerTimingHeader, recordServerMetric } from "@/lib/server-perf";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const startedAt = performance.now();
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  const db = await getDb();
  const url = new URL(req.url);
  const submissionId = url.searchParams.get("submissionId");
  const format = url.searchParams.get("format");
  const isExport = format === "csv" || format === "xlsx" || format === "json";

  const dbStart = performance.now();

  // Only load full project schema on export; normal list/detail views just verify workspace ownership
  const full = isExport ? await getFullProject(id, session.workspace.id) : null;
  if (isExport && !full) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }
  if (!isExport) {
    const owned = await db.queryOne<{ id: string }>(
      "SELECT id FROM projects WHERE id = ? AND workspace_id = ?",
      id,
      session.workspace.id
    );
    if (!owned) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
  }

  if (submissionId) {
    const sub = await db.queryOne(
      `SELECT s.*, r.anonymous_code, r.display_name, r.email, r.is_anonymous, r.consent_given, r.consent_timestamp
       FROM submissions s
       JOIN respondents r ON r.id = s.respondent_id
       WHERE s.id = ? AND s.project_id = ? AND s.workspace_id = ?`,
      submissionId,
      id,
      session.workspace.id
    );

    if (!sub) {
      return NextResponse.json({ error: "Submission not found" }, { status: 404 });
    }

    const [answers, messages, sessionContext, findings] = await Promise.all([
      db.queryAll(
        `SELECT sa.*, q.title as question_title, q.type as question_type
         FROM submission_answers sa
         JOIN questions q ON q.id = sa.question_id
         WHERE sa.submission_id = ?
         ORDER BY q.order_index ASC`,
        submissionId
      ),
      sub.session_id
        ? db.queryAll(
            `SELECT * FROM conversation_messages WHERE session_id = ? ORDER BY created_at ASC`,
            String(sub.session_id)
          )
        : Promise.resolve([]),
      sub.session_id
        ? db.queryAll(
            `SELECT * FROM session_context WHERE session_id = ? ORDER BY created_at ASC`,
            String(sub.session_id)
          )
        : Promise.resolve([]),
      db.queryAll(
        `SELECT * FROM extracted_findings WHERE submission_id = ? ORDER BY created_at ASC`,
        submissionId
      ),
    ]);
    const dbMs = performance.now() - dbStart;
    const totalMs = performance.now() - startedAt;
    const qCount = sub.session_id ? 6 : 4;
    recordServerMetric({
      route: "/api/projects/[id]/submissions",
      totalMs,
      dbMs,
      queryCount: qCount,
      status: 200,
      cacheHit: false,
    });

    return NextResponse.json(
      {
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
          respondent_name: sub.is_anonymous
            ? null
            : sub.display_name
            ? String(sub.display_name)
            : null,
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
      },
      {
        headers: {
          "Server-Timing": buildServerTimingHeader({ totalMs, dbMs, queryCount: qCount }),
        },
      }
    );
  }

  const rows = await db.queryAll(
    `SELECT s.*, r.anonymous_code, r.display_name, r.is_anonymous
     FROM submissions s
     JOIN respondents r ON r.id = s.respondent_id
     WHERE s.project_id = ? AND s.workspace_id = ?
     ORDER BY s.submitted_at DESC`,
    id,
    session.workspace.id
  );

  if (isExport && full) {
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

    // Batched export queries eliminate 2*N per-submission DB queries
    const [allAnswers, allConvMsgs] = await Promise.all([
      db.queryAll<{ submission_id: string; question_id: string; raw_value: string }>(
        `SELECT sa.submission_id, sa.question_id, sa.raw_value
         FROM submission_answers sa
         JOIN submissions s ON s.id = sa.submission_id
         WHERE s.project_id = ? AND s.workspace_id = ?`,
        id,
        session.workspace.id
      ),
      db.queryAll<{ session_id: string; role: string; content: string }>(
        `SELECT cm.session_id, cm.role, cm.content
         FROM conversation_messages cm
         JOIN collection_sessions cs ON cs.id = cm.session_id
         WHERE cs.project_id = ?
         ORDER BY cm.created_at ASC`,
        id
      ),
    ]);

    const answersBySub = new Map<string, Map<string, string>>();
    for (const a of allAnswers) {
      let m = answersBySub.get(a.submission_id);
      if (!m) {
        m = new Map();
        answersBySub.set(a.submission_id, m);
      }
      m.set(a.question_id, a.raw_value);
    }

    const msgsBySession = new Map<string, string[]>();
    for (const m of allConvMsgs) {
      const list = msgsBySession.get(m.session_id) ?? [];
      list.push(`[${m.role.toUpperCase()}]: ${m.content}`);
      msgsBySession.set(m.session_id, list);
    }

    const tableRows: Array<Array<string | number>> = [];
    const jsonRecords: Array<Record<string, unknown>> = [];

    for (const r of rows) {
      const subId = String(r.id);
      const ansMap = answersBySub.get(subId) ?? new Map<string, string>();
      const transcript = r.session_id
        ? (msgsBySession.get(String(r.session_id)) ?? []).join(" | ")
        : "";

      const rowCells: Array<string | number> = [
        subId,
        String(r.anonymous_code),
        String(r.collection_mode),
        String(r.status),
        String(r.processing_status),
        r.is_demo ? "yes" : "no",
        String(r.submitted_at),
        r.duration_seconds ? Number(r.duration_seconds) : "",
        String(r.summary ?? ""),
        ...qCols.map((q) => ansMap.get(q.id) ?? ""),
        transcript,
      ];
      tableRows.push(rowCells);

      if (format === "json") {
        const answersObj: Record<string, string> = {};
        for (const q of qCols) {
          if (ansMap.has(q.id)) answersObj[q.title] = ansMap.get(q.id) ?? "";
        }
        jsonRecords.push({
          submission_id: subId,
          respondent_code: String(r.anonymous_code),
          collection_mode: String(r.collection_mode),
          status: String(r.status),
          processing_status: String(r.processing_status),
          submitted_at: String(r.submitted_at),
          duration_seconds: r.duration_seconds ? Number(r.duration_seconds) : null,
          ai_summary: r.summary ? String(r.summary) : null,
          answers: answersObj,
          conversation_transcript: transcript || null,
        });
      }
    }

    if (format === "json") {
      const themes = await db.queryAll(
        "SELECT name, description, frequency_count, respondent_percentage FROM themes WHERE project_id = ? AND is_excluded = 0 AND merged_into_id IS NULL ORDER BY frequency_count DESC",
        id
      );
      const insights = await db.queryAll(
        "SELECT category, title, description, confidence_level, confidence_explanation, is_verified, created_at FROM ai_insights WHERE project_id = ? ORDER BY created_at DESC",
        id
      );
      return new NextResponse(
        JSON.stringify(
          {
            exported_at: new Date().toISOString(),
            project: {
              id: full.project.id,
              title: full.project.title,
              slug: full.project.slug,
              collection_mode: full.project.collection_mode,
            },
            submission_count: jsonRecords.length,
            submissions: jsonRecords,
            themes,
            insights,
          },
          null,
          2
        ),
        {
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Content-Disposition": `attachment; filename="${full.project.slug}-dataset.json"`,
          },
        }
      );
    }

    if (format === "xlsx") {
      const themes = await db.queryAll(
        "SELECT name, description, frequency_count, respondent_percentage FROM themes WHERE project_id = ? AND is_excluded = 0 AND merged_into_id IS NULL ORDER BY frequency_count DESC",
        id
      );
      const insights = await db.queryAll(
        "SELECT category, title, description, confidence_level, confidence_explanation, is_verified, created_at FROM ai_insights WHERE project_id = ? ORDER BY created_at DESC",
        id
      );
      const xlsxBytes = buildXlsxBytes([
        { name: "Submissions", headers, rows: tableRows },
        {
          name: "Themes",
          headers: ["Theme", "Description", "Respondents", "Percentage"],
          rows: themes.map((t) => [
            String(t.name),
            String(t.description ?? ""),
            Number(t.frequency_count ?? 0),
            Number(t.respondent_percentage ?? 0),
          ]),
        },
        {
          name: "Insights",
          headers: ["Category", "Title", "Description", "Confidence", "Explanation", "Verified", "Created"],
          rows: insights.map((i) => [
            String(i.category),
            String(i.title),
            String(i.description),
            String(i.confidence_level),
            String(i.confidence_explanation ?? ""),
            Boolean(i.is_verified) ? "Yes" : "No",
            String(i.created_at),
          ]),
        },
      ]);
      return new NextResponse(Buffer.from(xlsxBytes), {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${full.project.slug}-dataset.xlsx"`,
        },
      });
    }

    const lines = [
      headers.map(escapeCsvCell).join(","),
      ...tableRows.map((row) => row.map(escapeCsvCell).join(",")),
    ];

    return new NextResponse(lines.join("\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${full.project.slug}-dataset.csv"`,
      },
    });
  }

  const dbMs = performance.now() - dbStart;
  const totalMs = performance.now() - startedAt;
  recordServerMetric({
    route: "/api/projects/[id]/submissions",
    totalMs,
    dbMs,
    queryCount: 2,
    status: 200,
    cacheHit: false,
  });

  return NextResponse.json(
    {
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
        respondent_name: r.is_anonymous
          ? null
          : r.display_name
          ? String(r.display_name)
          : null,
      })),
    },
    {
      headers: {
        "Server-Timing": buildServerTimingHeader({ totalMs, dbMs, queryCount: 2 }),
      },
    }
  );
}
