import { z } from "zod";
import { getDb, newId, nowIso, logAudit } from "@/lib/db/sqlite";
import { getFullProject } from "@/lib/db/projects";
import { executeStructuredAi, recordAiUsage } from "../provider";
import { normalizeInsightCategory, type ReportSection } from "@/types/domain";
import type { DescriptiveStatBlock } from "./analysis-and-reports";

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

export async function generateResearchReportWithStats(params: {
  projectId: string;
  workspaceId: string;
  userId?: string | null;
  stats: {
    totalSubmissions: number;
    formSubmissions: number;
    conversationalSubmissions: number;
    avgDurationSeconds: number | null;
    questionStats: DescriptiveStatBlock[];
  };
}): Promise<{
  reportId: string;
  simulated: boolean;
  provider?: string;
  model?: string;
}> {
  const db = await getDb();
  const full = await getFullProject(params.projectId, params.workspaceId);
  if (!full) throw new Error("Project not found");

  const themes = await db.queryAll(
    "SELECT * FROM themes WHERE project_id = ? AND is_excluded = 0 AND merged_into_id IS NULL ORDER BY frequency_count DESC",
    params.projectId
  );

  const insights = await db.queryAll(
    "SELECT * FROM ai_insights WHERE project_id = ? ORDER BY created_at DESC",
    params.projectId
  );

  const evidenceRows = await db.queryAll(
    `SELECT te.quote, te.respondent_code, te.submission_id, t.name as theme_name
     FROM theme_evidence te
     JOIN themes t ON t.id = te.theme_id
     WHERE t.project_id = ? AND t.is_excluded = 0
     LIMIT 20`,
    params.projectId
  );

  const justifyAdvancedReasoning =
    (params.stats.formSubmissions > 0 &&
      params.stats.conversationalSubmissions > 0 &&
      params.stats.totalSubmissions >= 5) ||
    themes.length >= 5;

  const live = await executeStructuredAi({
    service: "ReportGenerationService",
    task: "report_generation",
    escalation: justifyAdvancedReasoning
      ? {
          reason: "deep_reasoning_required",
          detail: `Multi-mode or multi-theme report synthesis (n=${params.stats.totalSubmissions}, themes=${themes.length})`,
          reasoningEffort: "high",
        }
      : undefined,
    systemPrompt: `You are CCR Forms' ReportGenerationService.
Generate a rigorous 13-section CCR Forms Research Report as JSON: { "title": string, "sections": [{ "key": string, "title": string, "content": string }] }.
Sections MUST be in this exact order:
1. Research Title, 2. Executive Summary, 3. Research Objectives, 4. Methodology, 5. Respondent Overview, 6. Structured Findings, 7. Thematic Analysis, 8. Statistical Summaries, 9. Contextual Insights, 10. Inferences and Hypotheses, 11. Limitations, 12. Recommendations, 13. Supporting Evidence.
EPISTEMIC RULES:
- Strictly distinguish explicit respondent statements, clarified respondent statements, observed patterns, AI-generated interpretations, and unverified hypotheses.
- Never invent statistics, sample sizes, or respondent quotes. Cite actual respondent_codes (e.g., RESP-1001) and verbatim quotes from the input.`,
    userPrompt: JSON.stringify({
      project: full.project,
      objectives: full.objectives,
      dimensions: full.dimensions,
      stats: params.stats,
      themes,
      insights: insights.map((i) => ({
        ...i,
        category: normalizeInsightCategory(String(i.category)),
      })),
      evidence: evidenceRows,
    }),
    schema: reportSchema,
    temperature: 0.25,
    maxTokens: 4096,
  });

  let reportTitle = `${full.project.title} — Research Synthesis Report`;
  let sections: ReportSection[];
  let simulated = false;
  let provider: string | undefined;
  let model: string | undefined;

  if (live) {
    reportTitle = live.data.title;
    sections = live.data.sections;
    provider = live.provider;
    model = live.model;
  } else {
    simulated = true;
    provider = "demo";
    model = "demo-report-synthesizer";

    const normalizedInsights = insights.map((i) => ({
      title: String(i.title ?? ""),
      description: String(i.description ?? ""),
      confidence_explanation: String(i.confidence_explanation ?? ""),
      canonicalCategory: normalizeInsightCategory(String(i.category)),
    }));

    const explicitAndClarified = normalizedInsights.filter(
      (i) =>
        i.canonicalCategory === "explicit_statement" ||
        i.canonicalCategory === "clarified_statement" ||
        i.canonicalCategory === "observed_pattern"
    );
    const speculativeInsights = normalizedInsights.filter(
      (i) =>
        i.canonicalCategory === "ai_interpretation" ||
        i.canonicalCategory === "unverified_hypothesis"
    );

    const stats = params.stats;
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
        content: `This report synthesizes n = ${stats.totalSubmissions} total submissions (${stats.formSubmissions} traditional form, ${stats.conversationalSubmissions} conversational interview) collected under "${full.project.title}". Analysis identified ${themes.length} active research themes and ${insights.length} evidence-linked insights across all five epistemic tiers.`,
      },
      {
        key: "objectives",
        title: "3. Research Objectives",
        content:
          full.objectives.length > 0
            ? full.objectives
                .map(
                  (o, i) =>
                    `${i + 1}. ${o.title}${o.description ? ` — ${o.description}` : ""}`
                )
                .join("\n")
            : full.project.description ||
              "Explore structured respondent experiences and themes.",
      },
      {
        key: "methodology",
        title: "4. Methodology",
        content: `Data was collected via CCR Forms (mode: ${full.project.collection_mode.replace(
          /_/g,
          " "
        )}). All raw answers and interview transcripts were stored immutably before structured extraction and thematic synthesis, preserving separation between explicit/clarified respondent statements and AI interpretations.`,
      },
      {
        key: "respondent_overview",
        title: "5. Respondent Overview",
        content: `Total sample size: n = ${stats.totalSubmissions}.\n• Traditional Form submissions: ${stats.formSubmissions}\n• Conversational AI interviews: ${stats.conversationalSubmissions}\n• Average completion duration: ${
          stats.avgDurationSeconds
            ? `${stats.avgDurationSeconds} seconds`
            : "Not recorded"
        }.`,
      },
      {
        key: "structured_findings",
        title: "6. Structured Findings",
        content:
          explicitAndClarified.length > 0
            ? explicitAndClarified
                .map(
                  (i) =>
                    `• [${i.canonicalCategory.replace(/_/g, " ")}] ${i.title}: ${i.description}`
                )
                .join("\n")
            : "Run Response Processing after collecting submissions to populate structured findings.",
      },
      {
        key: "thematic_analysis",
        title: "7. Thematic Analysis",
        content:
          themes.length > 0
            ? themes
                .map(
                  (t, i) =>
                    `${i + 1}. ${t.name} — ${t.frequency_count} respondent(s) (${t.respondent_percentage}%): ${t.description}`
                )
                .join("\n")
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
            ? `Conversational interviews (${stats.conversationalSubmissions} sessions) supplied clarified respondent statements and verbatim explanations across ${full.dimensions.length} configured research dimensions.`
            : "No conversational interview transcripts were included in this wave; enabling Respondent Choice mode can add deeper qualitative context.",
      },
      {
        key: "inferences_hypotheses",
        title: "10. Inferences and Hypotheses",
        content:
          speculativeInsights.length > 0
            ? speculativeInsights
                .map(
                  (i) =>
                    `• [${i.canonicalCategory.replace(/_/g, " ")}] ${i.title}: ${i.description} (${i.confidence_explanation})`
                )
                .join("\n")
            : "No speculative interpretations or unverified hypotheses generated yet.",
      },
      {
        key: "limitations",
        title: "11. Limitations",
        content: `Current sample size is n = ${stats.totalSubmissions}${
          full.project.is_demo
            ? " (includes clearly labeled sample demonstration records)"
            : ""
        }. Findings should be treated as descriptive and exploratory until validated on a larger, representative sample.`,
      },
      {
        key: "recommendations",
        title: "12. Recommendations",
        content:
          themes.length > 0
            ? themes
                .slice(0, 3)
                .map(
                  (t, i) =>
                    `${i + 1}. Prioritize intervention design and follow-up validation around "${t.name}" (${t.respondent_percentage}% prevalence).`
                )
                .join("\n")
            : "1. Collect additional responses across both form and conversational modes before finalizing operational recommendations.",
      },
      {
        key: "supporting_evidence",
        title: "13. Supporting Evidence",
        content:
          evidenceRows.length > 0
            ? evidenceRows
                .slice(0, 12)
                .map(
                  (e) =>
                    `• [${e.respondent_code} · ${e.theme_name}]: "${e.quote}"`
                )
                .join("\n")
            : "No verbatim quotes linked yet.",
      },
    ];

    recordAiUsage({
      service: "ReportGenerationService",
      task: "report_generation",
      provider: "demo",
      model: "demo-report-synthesizer",
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      latencyMs: 20,
      simulated: true,
      fallbackUsed: false,
      status: "ok",
      timestamp: new Date().toISOString(),
    });
  }

  const prevRow = await db.queryOne<{ v: number | null }>(
    "SELECT MAX(version) as v FROM reports WHERE project_id = ?",
    params.projectId
  );
  const prevVersion = Number(prevRow?.v ?? 0);

  const reportId = newId();
  const ts = nowIso();
  await db.execute(
    `INSERT INTO reports (id, project_id, workspace_id, title, status, sections_json, generated_by, version, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?)`,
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

  await logAudit({
    workspaceId: params.workspaceId,
    userId: params.userId,
    action: "report.generated",
    entityType: "report",
    entityId: reportId,
    metadata: {
      title: reportTitle,
      project: full.project.title,
      provider: provider ?? "demo",
      model: model ?? "demo-report-synthesizer",
    },
  });

  return { reportId, simulated, provider, model };
}

export const ReportGenerationService = {
  generateResearchReportWithStats,
};
