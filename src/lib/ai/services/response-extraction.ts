import { z } from "zod";
import { getDb, newId, nowIso, type SqlParam } from "@/lib/db/sqlite";
import { callStructuredAi, recordAiUsage } from "../provider";

const extractionSchema = z.object({
  summary: z.string().min(5),
  categories: z.array(z.string()).default([]),
  findings: z.array(
    z.object({
      finding_type: z.enum([
        "fact",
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
): Promise<{ ok: boolean; findingsCount: number; simulated: boolean }> {
  const db = await getDb();
  const sub = await db.queryOne("SELECT * FROM submissions WHERE id = ?", submissionId);
  if (!sub) return { ok: false, findingsCount: 0, simulated: true };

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
        });
      }
    } else {
      const msgs = await db.queryAll(
        `SELECT id, content FROM conversation_messages
         WHERE (submission_id = ? OR session_id = ?) AND role = 'respondent'
         ORDER BY created_at ASC`,
        submissionId,
        sub.session_id ? String(sub.session_id) : ""
      );
      for (const m of msgs) {
        const txt = String(m.content ?? "").trim();
        if (!txt) continue;
        sourceItems.push({
          refId: String(m.id),
          sourceType: "conversation_message",
          label: "Respondent statement",
          text: txt,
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

    const live = await callStructuredAi({
      service: "ResponseExtractionService",
      systemPrompt: `You extract structured research findings from a single respondent submission.
Never invent statements. Every evidence_quote MUST be verbatim from the provided answers/messages.
Return JSON: { "summary": string, "categories": string[], "findings": [{ "finding_type": "fact|challenge|attitude|behaviour|contradiction|gap", "content": string, "normalized_category": string, "evidence_quote": string, "confidence": "high|medium|low" }] }`,
      userPrompt: JSON.stringify({
        mode,
        items: sourceItems.map((i) => ({ label: i.label, response: i.text })),
      }),
      schema: extractionSchema,
      temperature: 0.2,
    });

    let extracted: z.infer<typeof extractionSchema>;
    let simulated = false;

    if (live) {
      extracted = live.data;
    } else {
      simulated = true;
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
        return {
          finding_type: (isChallenge ? "challenge" : "fact") as "challenge" | "fact",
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
        summary: `Respondent provided ${sourceItems.length} ${mode === "form" ? "form answers" : "conversational turns"} highlighting ${Array.from(cats).slice(0, 2).join(" and ") || "study feedback"}.`,
        categories: Array.from(cats),
        findings,
      };

      recordAiUsage({
        service: "ResponseExtractionService",
        model: "demo-extractor",
        promptTokens: 0,
        completionTokens: 0,
        latencyMs: 8,
        simulated: true,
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
          s.text.toLowerCase().includes(f.evidence_quote.slice(0, 25).toLowerCase())
        ) ?? primarySource;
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
          f.evidence_quote,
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
    return { ok: true, findingsCount: extracted.findings.length, simulated };
  } catch (err) {
    console.warn("[ResponseExtractionService] Failed:", err);
    await db.execute(
      "UPDATE submissions SET processing_status = 'failed' WHERE id = ?",
      submissionId
    );
    return { ok: false, findingsCount: 0, simulated: true };
  }
}
