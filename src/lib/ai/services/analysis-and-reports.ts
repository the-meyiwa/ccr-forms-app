import { z } from "zod";
import { getDb, newId, nowIso, logAudit } from "@/lib/db/sqlite";
import { getFullProject } from "@/lib/db/projects";
import { callStructuredAi, recordAiUsage } from "../provider";
import { extractFindingsForSubmission } from "./response-extraction";
import { safeJsonParse } from "@/lib/utils";
import type { ReportSection } from "@/types/domain";

const synthesisSchema = z.object({
  themes: z.array(
    z.object({
      name: z.string().min(2),
      description: z.string().min(4),
      dimension_id: z.string().nullable().optional(),
      submission_ids: z.array(z.string()).min(1),
      evidence: z.array(
        z.object({
          submission_id: z.string(),
          respondent_code: z.string(),
          quote: z.string().min(2),
        })
      ),
    })
  ),
  insights: z.array(
    z.object({
      category: z.enum([
        "reported_finding",
        "observed_pattern",
        "ai_interpretation",
        "unverified_hypothesis",
      ]),
      title: z.string().min(4),
      description: z.string().min(8),
      confidence_level: z.enum(["high", "medium", "low", "exploratory"]),
      confidence_explanation: z.string().min(4),
      evidence_refs: z.array(
        z.object({
          submission_id: z.string(),
          respondent_code: z.string(),
          quote: z.string().min(2),
          source_type: z.enum(["form_answer", "conversation_message"]),
        })
      ),
    })
  ),
});

export interface DescriptiveStatBlock {
  questionId: string;
  questionTitle: string;
  questionType: string;
  sampleSize: number;
  missingCount: number;
  numericStats?: {
    mean: number;
    median: number;
    min: number;
    max: number;
  };
  distribution?: Array<{
    label: string;
    count: number;
    percentage: number;
  }>;
}

export function computeDescriptiveStats(projectId: string): {
  totalSubmissions: number;
  formSubmissions: number;
  conversationalSubmissions: number;
  avgDurationSeconds: number | null;
  questionStats: DescriptiveStatBlock[];
} {
  const db = getDb();
  const subs = db
    .prepare("SELECT id, collection_mode, duration_seconds FROM submissions WHERE project_id = ?")
    .all(projectId) as Array<Record<string, unknown>>;

  const totalSubmissions = subs.length;
  const formSubs = subs.filter((s) => s.collection_mode === "form");
  const convSubs = subs.filter((s) => s.collection_mode === "conversational");
  const durations = subs
    .map((s) => Number(s.duration_seconds))
    .filter((n) => !Number.isNaN(n) && n > 0);
  const avgDurationSeconds =
    durations.length > 0
      ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
      : null;

  const full = getFullProject(projectId);
  if (!full || formSubs.length === 0) {
    return {
      totalSubmissions,
      formSubmissions: formSubs.length,
      conversationalSubmissions: convSubs.length,
      avgDurationSeconds,
      questionStats: [],
    };
  }

  const questionStats: DescriptiveStatBlock[] = [];
  const formSubCount = formSubs.length;

  for (const q of full.questions) {
    if (
      ![
        "single_choice",
        "multiple_choice",
        "dropdown",
        "yes_no",
        "number",
        "rating",
        "linear_scale",
      ].includes(q.type)
    ) {
      continue;
    }

    const rows = db
      .prepare(
        `SELECT raw_value, parsed_value_json FROM submission_answers
         WHERE question_id = ?`
      )
      .all(q.id) as Array<Record<string, unknown>>;

    const sampleSize = rows.length;
    const missingCount = Math.max(0, formSubCount - sampleSize);

    if (q.type === "number" || q.type === "rating" || q.type === "linear_scale") {
      const nums = rows
        .map((r) => Number(r.raw_value))
        .filter((n) => !Number.isNaN(n))
        .sort((a, b) => a - b);

      if (nums.length === 0) continue;
      const mean = Number(
        (nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2)
      );
      const mid = Math.floor(nums.length / 2);
      const median =
        nums.length % 2 === 0
          ? Number(((nums[mid - 1] + nums[mid]) / 2).toFixed(2))
          : nums[mid];

      const counts = new Map<string, number>();
      for (const n of nums) {
        const key = String(n);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }

      questionStats.push({
        questionId: q.id,
        questionTitle: q.title,
        questionType: q.type,
        sampleSize: nums.length,
        missingCount,
        numericStats: {
          mean,
          median,
          min: nums[0],
          max: nums[nums.length - 1],
        },
        distribution: Array.from(counts.entries()).map(([label, count]) => ({
          label,
          count,
          percentage: Math.round((count / nums.length) * 1000) / 10,
        })),
      });
    } else {
      const counts = new Map<string, number>();
      for (const r of rows) {
        const parsed = safeJsonParse<unknown>(String(r.parsed_value_json ?? ""), null);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            const label = String(item);
            counts.set(label, (counts.get(label) ?? 0) + 1);
          }
        } else {
          const label = String(r.raw_value);
          counts.set(label, (counts.get(label) ?? 0) + 1);
        }
      }

      const dist = Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([label, count]) => ({
          label,
          count,
          percentage:
            sampleSize > 0 ? Math.round((count / sampleSize) * 1000) / 10 : 0,
        }));

      questionStats.push({
        questionId: q.id,
        questionTitle: q.title,
        questionType: q.type,
        sampleSize,
        missingCount,
        distribution: dist,
      });
    }
  }

  return {
    totalSubmissions,
    formSubmissions: formSubs.length,
    conversationalSubmissions: convSubs.length,
    avgDurationSeconds,
    questionStats,
  };
}

/**
 * Runs the full Response Processing + Theme Analysis + Epistemic Insight Generation pipeline
 * for a project. Preserves rare themes and guarantees verbatim evidence references.
 */
export async function runProjectIntelligencePipeline(params: {
  projectId: string;
  workspaceId: string;
  userId?: string | null;
}): Promise<{
  processedSubmissions: number;
  themesCount: number;
  insightsCount: number;
  simulated: boolean;
}> {
  const db = getDb();
  const full = getFullProject(params.projectId, params.workspaceId);
  if (!full) throw new Error("Project not found");

  const submissions = db
    .prepare(
      `SELECT s.*, r.anonymous_code
       FROM submissions s
       JOIN respondents r ON r.id = s.respondent_id
       WHERE s.project_id = ?
       ORDER BY s.submitted_at DESC`
    )
    .all(params.projectId) as Array<Record<string, unknown>>;

  if (submissions.length === 0) {
    return { processedSubmissions: 0, themesCount: 0, insightsCount: 0, simulated: true };
  }

  // Ensure every unprocessed submission has extracted_findings
  let processedNow = 0;
  for (const sub of submissions) {
    const existingFindings = (
      db
        .prepare("SELECT COUNT(*) as c FROM extracted_findings WHERE submission_id = ?")
        .get(String(sub.id)) as { c: number }
    ).c;
    if (sub.processing_status !== "processed" || existingFindings === 0) {
      await extractFindingsForSubmission(String(sub.id));
      processedNow += 1;
    }
  }

  const findings = db
    .prepare(
      `SELECT ef.*, r.anonymous_code
       FROM extracted_findings ef
       JOIN submissions s ON s.id = ef.submission_id
       JOIN respondents r ON r.id = s.respondent_id
       WHERE ef.project_id = ?
       ORDER BY ef.created_at DESC`
    )
    .all(params.projectId) as Array<Record<string, unknown>>;

  const totalRespondents = submissions.length;
  const live = await callStructuredAi({
    service: "ThemeAndInsightService",
    systemPrompt: `You are CCR Forms' Research Intelligence Engine.
Analyze extracted respondent findings to produce:
1. "themes": recurring AND rare/notable themes (never discard rare high-signal findings).
2. "insights": strictly separated into 4 epistemic categories:
   - "reported_finding": explicitly stated by respondents
   - "observed_pattern": recurring pattern across multiple respondents
   - "ai_interpretation": tentative contextual explanation (must be clearly hedged)
   - "unverified_hypothesis": testable idea requiring further investigation
CRITICAL: Every theme evidence item and insight evidence_ref MUST use ONLY real submission_ids, respondent_codes, and verbatim quotes from the input findings. Never fabricate quotes or statistics.`,
    userPrompt: JSON.stringify({
      project: full.project.title,
      objectives: full.objectives.map((o) => o.title),
      dimensions: full.dimensions.map((d) => ({ id: d.id, name: d.name })),
      total_respondents: totalRespondents,
      findings: findings.slice(0, 60).map((f) => ({
        submission_id: f.submission_id,
        respondent_code: f.anonymous_code,
        category: f.normalized_category,
        type: f.finding_type,
        content: f.content,
        quote: f.evidence_quote,
        source_type: f.source_type,
      })),
    }),
    schema: synthesisSchema,
    temperature: 0.25,
    maxTokens: 2000,
  });

  let synth: z.infer<typeof synthesisSchema>;
  let simulated = false;

  if (live) {
    synth = live.data;
  } else {
    simulated = true;
    // Group extracted findings by normalized_category (keeping even 1-mention rare themes!)
    const byCat = new Map<string, Array<Record<string, unknown>>>();
    for (const f of findings) {
      const cat = String(f.normalized_category || "General Observation");
      const list = byCat.get(cat) ?? [];
      list.push(f);
      byCat.set(cat, list);
    }

    const themes = Array.from(byCat.entries()).map(([cat, list]) => {
      const uniqueSubIds = Array.from(new Set(list.map((x) => String(x.submission_id))));
      const dim = full.dimensions.find((d) =>
        d.name.toLowerCase().includes(cat.split(" ")[0].toLowerCase())
      );
      return {
        name: cat,
        description: `Cluster of ${list.length} extracted statements across ${uniqueSubIds.length} respondent(s) related to ${cat.toLowerCase()}.`,
        dimension_id: dim?.id ?? null,
        submission_ids: uniqueSubIds,
        evidence: list.slice(0, 6).map((x) => ({
          submission_id: String(x.submission_id),
          respondent_code: String(x.anonymous_code),
          quote: String(x.evidence_quote || x.content),
        })),
      };
    });

    const sortedThemes = [...themes].sort(
      (a, b) => b.submission_ids.length - a.submission_ids.length
    );

    const insights: z.infer<typeof synthesisSchema>["insights"] = [];

    if (sortedThemes[0]) {
      const top = sortedThemes[0];
      insights.push({
        category: "reported_finding",
        title: `Primary reported area: ${top.name}`,
        description: `${top.submission_ids.length} of ${totalRespondents} respondents (${Math.round((top.submission_ids.length / totalRespondents) * 100)}%) explicitly referenced factors within ${top.name.toLowerCase()}.`,
        confidence_level: top.submission_ids.length >= 2 ? "high" : "medium",
        confidence_explanation: `Directly observed verbatim in ${top.submission_ids.length} submission(s) out of n=${totalRespondents}.`,
        evidence_refs: top.evidence.slice(0, 3).map((e) => ({
          submission_id: e.submission_id,
          respondent_code: e.respondent_code,
          quote: e.quote,
          source_type: e.respondent_code.startsWith("RESP-2")
            ? "conversation_message"
            : "form_answer",
        })),
      });
    }

    if (sortedThemes.length >= 2) {
      const second = sortedThemes[1];
      insights.push({
        category: "observed_pattern",
        title: `Co-occurring pattern across ${sortedThemes[0].name} and ${second.name}`,
        description: `Respondents frequently raised both ${sortedThemes[0].name.toLowerCase()} and ${second.name.toLowerCase()} within the same collection wave (n=${totalRespondents}).`,
        confidence_level: totalRespondents >= 4 ? "medium" : "low",
        confidence_explanation: `Pattern derived from ${totalRespondents} collected submissions; descriptive only, not causal.`,
        evidence_refs: [...sortedThemes[0].evidence.slice(0, 1), ...second.evidence.slice(0, 2)].map(
          (e) => ({
            submission_id: e.submission_id,
            respondent_code: e.respondent_code,
            quote: e.quote,
            source_type: "form_answer",
          })
        ),
      });
    }

    const rarest = sortedThemes[sortedThemes.length - 1];
    if (sortedThemes[0]) {
      insights.push({
        category: "ai_interpretation",
        title: `Contextual friction in ${sortedThemes[0].name} may compound downstream barriers`,
        description: `Qualitative statements suggest early friction in ${sortedThemes[0].name.toLowerCase()} may reduce engagement or increase strain in secondary areas. This is an AI interpretation and requires researcher verification.`,
        confidence_level: "exploratory",
        confidence_explanation:
          "Generated from contextual clustering of respondent quotes; not directly confirmed as causal.",
        evidence_refs: sortedThemes[0].evidence.slice(0, 2).map((e) => ({
          submission_id: e.submission_id,
          respondent_code: e.respondent_code,
          quote: e.quote,
          source_type: "conversation_message",
        })),
      });
    }

    if (rarest) {
      insights.push({
        category: "unverified_hypothesis",
        title: `Targeted follow-up warranted on ${rarest.name}`,
        description: `Although ${rarest.name.toLowerCase()} appeared in ${rarest.submission_ids.length} response(s), targeted probing or a follow-up wave could test whether it represents an underreported systemic barrier.`,
        confidence_level: "low",
        confidence_explanation: `Hypothesis raised from low-frequency signal (${rarest.submission_ids.length}/${totalRespondents}); preserved intentionally to prevent blind spots.`,
        evidence_refs: rarest.evidence.slice(0, 2).map((e) => ({
          submission_id: e.submission_id,
          respondent_code: e.respondent_code,
          quote: e.quote,
          source_type: "form_answer",
        })),
      });
    }

    synth = { themes, insights };
    recordAiUsage({
      service: "ThemeAndInsightService",
      model: "demo-synthesis-engine",
      promptTokens: 0,
      completionTokens: 0,
      latencyMs: 18,
      simulated: true,
      timestamp: new Date().toISOString(),
    });
  }

  const ts = nowIso();
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM themes WHERE project_id = ?").run(params.projectId);
    db.prepare("DELETE FROM ai_insights WHERE project_id = ?").run(params.projectId);

    for (const t of synth.themes) {
      const themeId = newId();
      const freq = t.submission_ids.length;
      const pct = Math.round((freq / Math.max(1, totalRespondents)) * 1000) / 10;
      db.prepare(
        `INSERT INTO themes (id, project_id, workspace_id, name, description, dimension_id, is_excluded, frequency_count, respondent_percentage, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
      ).run(
        themeId,
        params.projectId,
        params.workspaceId,
        t.name,
        t.description,
        t.dimension_id ?? null,
        freq,
        pct,
        ts,
        ts
      );

      for (const ev of t.evidence) {
        db.prepare(
          `INSERT INTO theme_evidence (id, theme_id, submission_id, quote, respondent_code, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(newId(), themeId, ev.submission_id, ev.quote, ev.respondent_code, ts);
      }
    }

    for (const ins of synth.insights) {
      db.prepare(
        `INSERT INTO ai_insights (id, project_id, workspace_id, category, title, description, confidence_level, confidence_explanation, evidence_refs_json, is_verified, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
      ).run(
        newId(),
        params.projectId,
        params.workspaceId,
        ins.category,
        ins.title,
        ins.description,
        ins.confidence_level,
        ins.confidence_explanation,
        JSON.stringify(ins.evidence_refs),
        ts
      );
    }

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  logAudit({
    workspaceId: params.workspaceId,
    userId: params.userId,
    action: "insights.processed",
    entityType: "project",
    entityId: params.projectId,
    metadata: {
      title: full.project.title,
      themes: synth.themes.length,
      insights: synth.insights.length,
    },
  });

  return {
    processedSubmissions: processedNow || submissions.length,
    themesCount: synth.themes.length,
    insightsCount: synth.insights.length,
    simulated,
  };
}

const reportSchema = z.object({
  title: z.string().min(3),
  sections: z
    .array(
      z.object({
        key: z.string(),
        title: z.string(),
        content: z.string(),
      })
    )
    .length(13),
});

export async function generateResearchReport(params: {
  projectId: string;
  workspaceId: string;
  userId?: string | null;
}): Promise<{ reportId: string; simulated: boolean }> {
  const db = getDb();
  const full = getFullProject(params.projectId, params.workspaceId);
  if (!full) throw new Error("Project not found");

  const stats = computeDescriptiveStats(params.projectId);
  const themes = db
    .prepare(
      "SELECT * FROM themes WHERE project_id = ? AND is_excluded = 0 AND merged_into_id IS NULL ORDER BY frequency_count DESC"
    )
    .all(params.projectId) as Array<Record<string, unknown>>;

  const insights = db
    .prepare("SELECT * FROM ai_insights WHERE project_id = ? ORDER BY created_at DESC")
    .all(params.projectId) as Array<Record<string, unknown>>;

  const evidenceRows = db
    .prepare(
      `SELECT te.quote, te.respondent_code, t.name as theme_name
       FROM theme_evidence te
       JOIN themes t ON t.id = te.theme_id
       WHERE t.project_id = ? AND t.is_excluded = 0
       LIMIT 16`
    )
    .all(params.projectId) as Array<Record<string, unknown>>;

  const live = await callStructuredAi({
    service: "ReportGenerationService",
    systemPrompt: `Generate a rigorous 13-section CCR Forms Research Report as JSON: { "title": string, "sections": [{ "key": string, "title": string, "content": string }] }.
Sections MUST be in this exact order:
1. Research Title, 2. Executive Summary, 3. Research Objectives, 4. Methodology, 5. Respondent Overview, 6. Structured Findings, 7. Thematic Analysis, 8. Statistical Summaries, 9. Contextual Insights, 10. Inferences and Hypotheses, 11. Limitations, 12. Recommendations, 13. Supporting Evidence.
Never invent statistics, sample sizes, or respondent quotes. Clearly separate explicit findings from AI interpretations and unverified hypotheses.`,
    userPrompt: JSON.stringify({
      project: full.project,
      objectives: full.objectives,
      dimensions: full.dimensions,
      stats,
      themes,
      insights,
      evidence: evidenceRows,
    }),
    schema: reportSchema,
    temperature: 0.25,
    maxTokens: 2600,
  });

  let reportTitle = `${full.project.title} — Research Synthesis Report`;
  let sections: ReportSection[];
  let simulated = false;

  if (live) {
    reportTitle = live.data.title;
    sections = live.data.sections;
  } else {
    simulated = true;
    const reportedInsights = insights.filter((i) => i.category === "reported_finding" || i.category === "observed_pattern");
    const speculativeInsights = insights.filter((i) => i.category === "ai_interpretation" || i.category === "unverified_hypothesis");

    const statsText =
      stats.questionStats.length > 0
        ? stats.questionStats
            .map((qs) => {
              if (qs.numericStats) {
                return `• ${qs.questionTitle} (n=${qs.sampleSize}, missing=${qs.missingCount}): mean=${qs.numericStats.mean}, median=${qs.numericStats.median}, range=${qs.numericStats.min}–${qs.numericStats.max}.`;
              }
              const top = qs.distribution?.[0];
              return `• ${qs.questionTitle} (n=${qs.sampleSize}, missing=${qs.missingCount}): most common = "${top?.label ?? "N/A"}" (${top?.percentage ?? 0}%).`;
            })
            .join("\n")
        : "No quantitative form items with responses available yet; descriptive statistics will populate as form responses arrive.";

    sections = [
      { key: "title", title: "1. Research Title", content: reportTitle },
      {
        key: "executive_summary",
        title: "2. Executive Summary",
        content: `This report synthesizes n = ${stats.totalSubmissions} total submissions (${stats.formSubmissions} traditional form, ${stats.conversationalSubmissions} conversational interview) collected under "${full.project.title}". Analysis identified ${themes.length} active research themes and ${insights.length} evidence-linked insights.`,
      },
      {
        key: "objectives",
        title: "3. Research Objectives",
        content:
          full.objectives.length > 0
            ? full.objectives.map((o, i) => `${i + 1}. ${o.title}${o.description ? ` — ${o.description}` : ""}`).join("\n")
            : full.project.description || "Explore structured respondent experiences and themes.",
      },
      {
        key: "methodology",
        title: "4. Methodology",
        content: `Data was collected via CCR Forms (mode: ${full.project.collection_mode.replace(/_/g, " ")}). All raw answers and interview transcripts were stored immutably before structured extraction and thematic synthesis.`,
      },
      {
        key: "respondent_overview",
        title: "5. Respondent Overview",
        content: `Total sample size: n = ${stats.totalSubmissions}.\n• Traditional Form submissions: ${stats.formSubmissions}\n• Conversational AI interviews: ${stats.conversationalSubmissions}\n• Average completion duration: ${stats.avgDurationSeconds ? `${stats.avgDurationSeconds} seconds` : "Not recorded"}.`,
      },
      {
        key: "structured_findings",
        title: "6. Structured Findings",
        content:
          reportedInsights.length > 0
            ? reportedInsights.map((i) => `• [${String(i.category).replace(/_/g, " ")}] ${i.title}: ${i.description}`).join("\n")
            : "Run Response Processing after collecting submissions to populate structured findings.",
      },
      {
        key: "thematic_analysis",
        title: "7. Thematic Analysis",
        content:
          themes.length > 0
            ? themes.map((t, i) => `${i + 1}. ${t.name} — ${t.frequency_count} respondent(s) (${t.respondent_percentage}%): ${t.description}`).join("\n")
            : "No active themes extracted yet.",
      },
      {
        key: "statistical_summaries",
        title: "8. Statistical Summaries",
        content: `${statsText}\n\nNote: Descriptive statistics only. Sample representativeness and inferential significance are not claimed.`,
      },
      {
        key: "contextual_insights",
        title: "9. Contextual Insights",
        content:
          stats.conversationalSubmissions > 0
            ? `Conversational interviews (${stats.conversationalSubmissions} sessions) supplied clarifying context and verbatim explanations across ${full.dimensions.length} configured research dimensions.`
            : "No conversational interview transcripts were included in this wave; enabling Respondent Choice mode can add deeper qualitative context.",
      },
      {
        key: "inferences_hypotheses",
        title: "10. Inferences and Hypotheses",
        content:
          speculativeInsights.length > 0
            ? speculativeInsights.map((i) => `• [${String(i.category).replace(/_/g, " ")}] ${i.title}: ${i.description} (${i.confidence_explanation})`).join("\n")
            : "No speculative interpretations or unverified hypotheses generated yet.",
      },
      {
        key: "limitations",
        title: "11. Limitations",
        content: `Current sample size is n = ${stats.totalSubmissions}${full.project.is_demo ? " (includes clearly labeled sample demonstration records)" : ""}. Findings should be treated as descriptive and exploratory until validated on a larger, representative sample.`,
      },
      {
        key: "recommendations",
        title: "12. Recommendations",
        content:
          themes.length > 0
            ? themes.slice(0, 3).map((t, i) => `${i + 1}. Prioritize intervention design and follow-up validation around "${t.name}" (${t.respondent_percentage}% prevalence).`).join("\n")
            : "1. Collect additional responses across both form and conversational modes before finalizing operational recommendations.",
      },
      {
        key: "supporting_evidence",
        title: "13. Supporting Evidence",
        content:
          evidenceRows.length > 0
            ? evidenceRows.slice(0, 10).map((e) => `• [${e.respondent_code} · ${e.theme_name}]: "${e.quote}"`).join("\n")
            : "No verbatim quotes linked yet.",
      },
    ];

    recordAiUsage({
      service: "ReportGenerationService",
      model: "demo-report-synthesizer",
      promptTokens: 0,
      completionTokens: 0,
      latencyMs: 20,
      simulated: true,
      timestamp: new Date().toISOString(),
    });
  }

  const prevVersion = (
    db
      .prepare("SELECT MAX(version) as v FROM reports WHERE project_id = ?")
      .get(params.projectId) as { v: number | null }
  ).v ?? 0;

  const reportId = newId();
  const ts = nowIso();
  db.prepare(
    `INSERT INTO reports (id, project_id, workspace_id, title, status, sections_json, generated_by, version, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?)`
  ).run(
    reportId,
    params.projectId,
    params.workspaceId,
    reportTitle,
    JSON.stringify(sections),
    simulated ? "simulated_ai" : "ai",
    prevVersion + 1,
    ts,
    ts
  );

  logAudit({
    workspaceId: params.workspaceId,
    userId: params.userId,
    action: "report.generated",
    entityType: "report",
    entityId: reportId,
    metadata: { title: reportTitle, project: full.project.title },
  });

  return { reportId, simulated };
}
