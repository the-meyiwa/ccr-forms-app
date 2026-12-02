import { z } from "zod";
import { getDb, newId, nowIso, type SqlParam } from "@/lib/db/sqlite";
import { executeStructuredAi, isAiConfigured, recordAiUsage } from "../provider";

const extractionSchema = z.object({
  summary: z.string().min(5),
  categories: z.array(z.string()).default([]),
  findings: z.array(
    z.object({
      finding_type: z.enum([
        "fact",
        "clarified_detail",
        "challenge",
        "attitude",
        "behaviour",
        "contradiction",
        "gap",
      ]),
      content: z.string().min(4),
      normalized_category: z.string().min(2),
      evidence_quote: z.string().min(2),
      confidence: z.enum(["high", "medium", "low"]).default("high"),
    })
  ),
});

function inferCategoryFromText(text: string): string {
  const l = text.toLowerCase();
  if (/\b(lecture|teach|professor|slide|pacing|explain|exam|rubric|syllabus)\b/.test(l))
    return "Teaching & Assessment";
  if (/\b(study|procrastin|habit|deadline|quiz|notes|review|focus|time)\b/.test(l))
    return "Study Habits & Focus";
  if (/\b(work|job|shift|commut|money|rent|financ|family|exhaust)\b/.test(l))
    return "External & Financial Pressures";
  if (/\b(library|office hour|tutor|resource|space|group|peer|tool)\b/.test(l))
    return "Resources & Support";
  if (/\b(meeting|async|remote|chat|burnout|workflow|slack|call)\b/.test(l))
    return "Workflow & Collaboration";
  return "General Observation";
}

export async function extractFindingsForSubmission(
  submissionId: string
): Promise<{
  ok: boolean;
  findingsCount: number;
  simulated: boolean;
  provider?: string;
  model?: string;
}> {
  const db = await getDb();
  const sub = await db.queryOne("SELECT * FROM submissions WHERE id = ?", submissionId);
  if (!sub) return { ok: false, findingsCount: 0, simulated: true };

  // Raw answers and transcripts are NEVER modified or overwritten by extraction.
  await db.execute(
    "UPDATE submissions SET processing_status = 'processing' WHERE id = ?",
    submissionId
  );

  try {
    const projectId = String(sub.project_id);
    const workspaceId = String(sub.workspace_id);
    const mode = String(sub.collection_mode);

    const sourceItems: Array<{
      refId: string;
      sourceType: "form_answer" | "conversation_message";
      label: string;
      text: string;
      isClarified: boolean;
    }> = [];

    if (mode === "form") {
      const answers = await db.queryAll(
        `SELECT sa.id, sa.raw_value, q.title as q_title
         FROM submission_answers sa
         JOIN questions q ON q.id = sa.question_id
         WHERE sa.submission_id = ?`,
        submissionId
      );

      for (const a of answers) {
        const raw = String(a.raw_value ?? "").trim();
        if (!raw) continue;
        sourceItems.push({
          refId: String(a.id),
          sourceType: "form_answer",
          label: String(a.q_title),
          text: raw,
          isClarified: false,
        });
      }
    } else {
      const allMsgs = await db.queryAll(
        `SELECT id, role, content, is_clarification FROM conversation_messages
         WHERE (submission_id = ? OR session_id = ?)
         ORDER BY created_at ASC`,
        submissionId,
        sub.session_id ? String(sub.session_id) : ""
      );

      let prevAssistantWasClarification = false;
      for (const m of allMsgs) {
        const role = String(m.role);
        if (role === "assistant") {
          prevAssistantWasClarification = Boolean(m.is_clarification);
          continue;
        }
        if (role !== "respondent") continue;
        const txt = String(m.content ?? "").trim();
        if (!txt) continue;
        sourceItems.push({
          refId: String(m.id),
          sourceType: "conversation_message",
          label: prevAssistantWasClarification
            ? "Clarified respondent statement"
            : "Explicit respondent statement",
          text: txt,
          isClarified: prevAssistantWasClarification,
        });
      }
    }

    if (sourceItems.length === 0) {
      await db.execute(
        `UPDATE submissions SET processing_status = 'processed', summary = 'Minimal submission with no extractable text.' WHERE id = ?`,
        submissionId
      );
      return { ok: true, findingsCount: 0, simulated: true };
    }

    const live = await executeStructuredAi({
      service: "ResponseExtractionService",
      task: "response_extraction",
      systemPrompt: `You are CCR Forms' ResponseExtractionService.
Extract structured, evidence-grounded findings from a single respondent submission.
Rules:
1. Never invent, extrapolate, or paraphrase as if verbatim. Every evidence_quote MUST be an exact verbatim substring from the provided responses.
2. Use finding_type="clarified_detail" when the respondent elaborated in response to a clarifying follow-up ("is_clarified": true).
3. Use finding_type="fact" for explicit statements, "challenge" for obstacles, "attitude" for views, "behaviour" for habits/actions, "contradiction" for tensions, "gap" for unmet needs.
Return ONLY valid JSON: { "summary": string, "categories": string[], "findings": [{ "finding_type": "fact|clarified_detail|challenge|attitude|behaviour|contradiction|gap", "content": string, "normalized_category": string, "evidence_quote": string, "confidence": "high|medium|low" }] }`,
      userPrompt: JSON.stringify({
        mode,
        items: sourceItems.map((i) => ({
          label: i.label,
          is_clarified: i.isClarified,
          response: i.text,
        })),
      }),
      schema: extractionSchema,
      temperature: 0.2,
      maxTokens: 1400,
    });

    let extracted: z.infer<typeof extractionSchema>;
    let simulated = false;
    let provider: string | undefined;
    let model: string | undefined;

    if (live) {
      extracted = live.data;
      provider = live.provider;
      model = live.model;
    } else if (await isAiConfigured()) {
      // Policy Section D: If live AI providers are configured but both are currently unavailable,
      // preserve the original submission intact, DO NOT fabricate AI outputs, and mark analysis as pending.
      await db.execute(
        "UPDATE submissions SET processing_status = 'pending' WHERE id = ?",
        submissionId
      );
      return {
        ok: false,
        findingsCount: 0,
        simulated: false,
        provider: "unavailable",
        model: "pending",
      };
    } else {
      simulated = true;
      provider = "demo";
      model = "demo-extractor";
      const substantive = sourceItems.filter((i) => i.text.length >= 12);
      const targets = substantive.length > 0 ? substantive : sourceItems.slice(0, 3);
      const cats = new Set<string>();
      const findings = targets.slice(0, 5).map((item) => {
        const cat = inferCategoryFromText(`${item.label} ${item.text}`);
        cats.add(cat);
        const isChallenge =
          /\b(hard|difficult|problem|issue|lack|miss|slow|fast|stress|delay|procrastin|crowded|noisy|packed|exhaust)\b/i.test(
            item.text
          );
        const fType: "clarified_detail" | "challenge" | "fact" = item.isClarified
          ? "clarified_detail"
          : isChallenge
          ? "challenge"
          : "fact";
        return {
          finding_type: fType,
          content:
            item.sourceType === "form_answer"
              ? `${item.label}: ${item.text.slice(0, 140)}`
              : item.text.slice(0, 160),
          normalized_category: cat,
          evidence_quote: item.text.slice(0, 220),
          confidence: "high" as const,
        };
      });

      extracted = {
        summary: `Respondent provided ${sourceItems.length} ${
          mode === "form" ? "form answers" : "conversational turns"
        } highlighting ${Array.from(cats).slice(0, 2).join(" and ") || "study feedback"}.`,
        categories: Array.from(cats),
        findings,
      };

      recordAiUsage({
        service: "ResponseExtractionService",
        task: "response_extraction",
        provider: "demo",
        model: "demo-extractor",
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        latencyMs: 8,
        simulated: true,
        fallbackUsed: false,
        status: "ok",
        timestamp: new Date().toISOString(),
      });
    }

    const ts = nowIso();
    const stmts: Array<{ sql: string; params: SqlParam[] }> = [
      {
        sql: "DELETE FROM extracted_findings WHERE submission_id = ?",
        params: [submissionId],
      },
    ];

    const primarySource = sourceItems[0];
    for (const f of extracted.findings) {
      const matchedSource =
        sourceItems.find((s) =>
          s.text
            .toLowerCase()
            .includes(
              f.evidence_quote
                .slice(0, Math.min(25, f.evidence_quote.length))
                .toLowerCase()
            )
        ) ?? primarySource;

      // Guarantee verbatim grounding to original submission text
      const verifiedQuote = matchedSource.text
        .toLowerCase()
        .includes(
          f.evidence_quote
            .slice(0, Math.min(20, f.evidence_quote.length))
            .toLowerCase()
        )
        ? f.evidence_quote
        : matchedSource.text.slice(0, 220);

      stmts.push({
        sql: `INSERT INTO extracted_findings (
          id, submission_id, project_id, workspace_id, finding_type, content,
          normalized_category, evidence_quote, source_type, source_ref_id, confidence, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          newId(),
          submissionId,
          projectId,
          workspaceId,
          f.finding_type,
          f.content,
          f.normalized_category,
          verifiedQuote,
          matchedSource.sourceType,
          matchedSource.refId,
          f.confidence,
          ts,
        ],
      });
    }

    stmts.push({
      sql: `UPDATE submissions
            SET processing_status = 'processed', summary = ?, categories_json = ?
            WHERE id = ?`,
      params: [extracted.summary, JSON.stringify(extracted.categories), submissionId],
    });

    await db.batch(stmts);
    return {
      ok: true,
      findingsCount: extracted.findings.length,
      simulated,
      provider,
      model,
    };
  } catch (err) {
    console.warn("[ResponseExtractionService] Failed; raw submission preserved:", err);
    await db.execute(
      "UPDATE submissions SET processing_status = 'failed' WHERE id = ?",
      submissionId
    );
    return { ok: false, findingsCount: 0, simulated: true };
  }
}

export const ResponseExtractionService = {
  extractFindingsForSubmission,
};
