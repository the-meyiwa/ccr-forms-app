import { z } from "zod";
import { getDb, newId, nowIso, logAudit } from "@/lib/db/sqlite";
import { getFullProject } from "@/lib/db/projects";
import { executeStructuredAi, recordAiUsage } from "../provider";
import { normalizeInsightCategory, type ReportSection } from "@/types/domain";
import type { DescriptiveStatBlock } from "./analysis-and-reports";

export const REPORT_SECTION_CATALOG = [
  { key: "executive_summary", label: "Executive Summary", defaultOn: true },
  { key: "research_background", label: "Research Background", defaultOn: true },
  { key: "objectives", label: "Research Objectives", defaultOn: true },
  { key: "methodology", label: "Methodology", defaultOn: true },
  { key: "respondent_characteristics", label: "Respondent Characteristics", defaultOn: true },
  { key: "descriptive_statistics", label: "Descriptive Statistics", defaultOn: true },
  { key: "thematic_analysis", label: "Thematic Analysis", defaultOn: true },
  { key: "key_findings", label: "Key Evidence-Linked Findings", defaultOn: true },
  { key: "cross_group_comparisons", label: "Cross-Group Comparisons", defaultOn: true },
  { key: "contradictions", label: "Contradictions & Tensions", defaultOn: true },
  { key: "limitations", label: "Analytical Limitations", defaultOn: true },
  { key: "interpretations", label: "AI Interpretations & Hypotheses", defaultOn: true },
  { key: "recommendations", label: "Recommendations", defaultOn: true },
  { key: "appendices", label: "Appendices & Supporting Evidence", defaultOn: true },
] as const;

export type ReportSectionKey = (typeof REPORT_SECTION_CATALOG)[number]["key"];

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
    .min(1),
});

export async function generateResearchReportWithStats(params: {
  projectId: string;
  workspaceId: string;
  userId?: string | null;
  selectedSectionKeys?: string[];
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

  const validKeys = new Set<string>(REPORT_SECTION_CATALOG.map((s) => s.key));
  const requestedCatalog =
    params.selectedSectionKeys && params.selectedSectionKeys.length > 0
      ? REPORT_SECTION_CATALOG.filter((s) =>
          params.selectedSectionKeys!.includes(s.key) && validKeys.has(s.key)
        )
      : [...REPORT_SECTION_CATALOG];
  const activeCatalog =
    requestedCatalog.length > 0 ? requestedCatalog : [...REPORT_SECTION_CATALOG];

  const [themes, insights, evidenceRows, contradictionRows] = await Promise.all([
    db.queryAll(
      "SELECT * FROM themes WHERE project_id = ? AND is_excluded = 0 AND merged_into_id IS NULL ORDER BY frequency_count DESC",
      params.projectId
    ),
    db.queryAll(
      "SELECT * FROM ai_insights WHERE project_id = ? ORDER BY created_at DESC",
      params.projectId
    ),
    db.queryAll(
      `SELECT te.quote, te.respondent_code, te.submission_id, t.name as theme_name
       FROM theme_evidence te
       JOIN themes t ON t.id = te.theme_id
       WHERE t.project_id = ? AND t.is_excluded = 0
       LIMIT 24`,
      params.projectId
    ),
    db.queryAll(
      `SELECT sc.description, sc.evidence_quote, r.anonymous_code
       FROM session_context sc
       JOIN collection_sessions cs ON cs.id = sc.session_id
       JOIN respondents r ON r.id = cs.respondent_id
       WHERE cs.project_id = ? AND sc.provenance_type = 'contradiction'
       ORDER BY sc.created_at DESC LIMIT 12`,
      params.projectId
    ),
  ]);

  const justifyAdvancedReasoning =
    (params.stats.formSubmissions > 0 &&
      params.stats.conversationalSubmissions > 0 &&
      params.stats.totalSubmissions >= 5) ||
    themes.length >= 5 ||
    contradictionRows.length >= 2;

  const sectionSpecList = activeCatalog
    .map((s, i) => `${i + 1}. key="${s.key}" — "${i + 1}. ${s.label}"`)
    .join("\n");

  const live = await executeStructuredAi({
    service: "ReportGenerationService",
    task: "report_generation",
    escalation: justifyAdvancedReasoning
      ? {
          reason: "deep_reasoning_required",
          detail: `Multi-mode or complex synthesis (n=${params.stats.totalSubmissions}, themes=${themes.length}, contradictions=${contradictionRows.length})`,
          reasoningEffort: "high",
        }
      : undefined,
    systemPrompt: `You are CCR Forms' ReportGenerationService.
Generate a rigorous, evidence-grounded CCR Forms Research Report as JSON: { "title": string, "sections": [{ "key": string, "title": string, "content": string }] }.
Include EXACTLY these requested sections in this exact order:
${sectionSpecList}

EPISTEMIC & INTEGRITY RULES:
- Strictly separate direct observations, descriptive statistics, identified themes, AI interpretations, unverified hypotheses, contradictions, and recommendations.
- Never invent statistics, sample sizes, significance claims, or respondent quotes.
- Cite actual respondent_codes (e.g., RESP-1001) and verbatim quotes from the input.
- Explicitly note small sample size, missingness, and single-mode limitations where applicable.`,
    userPrompt: JSON.stringify({
      project: full.project,
      objectives: full.objectives,
      dimensions: full.dimensions,
      stats: params.stats,
      themes,
      contradictions: contradictionRows,
      insights: insights.map((i) => ({
        category: normalizeInsightCategory(String(i.category)),
        title: String(i.title ?? ""),
        description: String(i.description ?? ""),
        confidence_level: String(i.confidence_level ?? ""),
        confidence_explanation: String(i.confidence_explanation ?? ""),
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
        : "No quantitative form items with responses available yet; descriptive statistics will populate as structured responses arrive.";

    const contentMap: Record<ReportSectionKey, string> = {
      executive_summary: `This report synthesizes n = ${stats.totalSubmissions} total submissions (${stats.formSubmissions} traditional form, ${stats.conversationalSubmissions} conversational AI interview) collected under "${full.project.title}". Analysis identified ${themes.length} active research themes, ${insights.length} evidence-linked insights, and ${contradictionRows.length} surfaced contradiction(s).`,
      research_background:
        full.project.description ||
        `Study "${full.project.title}" conducted via CCR Forms to capture structured and contextual respondent evidence.`,
      objectives:
        full.objectives.length > 0
          ? full.objectives
              .map(
                (o, i) =>
                  `${i + 1}. ${o.title}${o.description ? ` — ${o.description}` : ""}`
              )
              .join("\n")
          : "Explore structured respondent experiences and themes.",
      methodology: `Data was collected via CCR Forms (mode: ${full.project.collection_mode.replace(
        /_/g,
        " "
      )}). All raw answers and interview transcripts remain immutable prior to extraction and synthesis, maintaining strict separation between respondent statements and AI-generated interpretations.`,
      respondent_characteristics: `Total sample size: n = ${stats.totalSubmissions}.\n• Traditional Form submissions: ${stats.formSubmissions}\n• Conversational AI interviews: ${stats.conversationalSubmissions}\n• Average completion duration: ${
        stats.avgDurationSeconds ? `${stats.avgDurationSeconds} seconds` : "Not recorded"
      }.`,
      descriptive_statistics: `${statsText}\n\nNote: Descriptive statistics only. No inferential significance or causal relationship is claimed.`,
      thematic_analysis:
        themes.length > 0
          ? themes
              .map(
                (t, i) =>
                  `${i + 1}. ${t.name} — ${t.frequency_count} respondent(s) (${t.respondent_percentage}%): ${t.description}`
              )
              .join("\n")
          : "No active themes extracted yet.",
      key_findings:
        explicitAndClarified.length > 0
          ? explicitAndClarified
              .map(
                (i) =>
                  `• [${i.canonicalCategory.replace(/_/g, " ")}] ${i.title}: ${i.description}`
              )
              .join("\n")
          : "Run Insights processing after collecting submissions to populate evidence-linked findings.",
      cross_group_comparisons:
        stats.formSubmissions > 0 && stats.conversationalSubmissions > 0
          ? `Responses span both Traditional Form (n=${stats.formSubmissions}) and Conversational AI (n=${stats.conversationalSubmissions}) modes. Subgroups with fewer than n=3 respondents are anonymity-protected; descriptive differences do not imply causation.`
          : `All collected submissions currently come from a single mode (${
              stats.conversationalSubmissions > 0 ? "conversational" : "traditional form"
            }). Enable Respondent Choice mode to enable cross-mode comparison.`,
      contradictions:
        contradictionRows.length > 0
          ? contradictionRows
              .map(
                (c) =>
                  `• [${c.anonymous_code}] ${c.description} — Quote: "${c.evidence_quote}"`
              )
              .join("\n")
          : "No direct intra-respondent contradictions have been flagged in the collected dataset so far.",
      limitations: [
        `• Sample size: n = ${stats.totalSubmissions}${
          stats.totalSubmissions < 10
            ? " (small exploratory sample; not statistically representative)."
            : "."
        }`,
        stats.formSubmissions === 0 || stats.conversationalSubmissions === 0
          ? "• Collection-mode coverage: data comes from a single collection interface."
          : "• Multi-mode collection: form and conversational responses reflect different prompting depth.",
        "• Correlation vs. causation: descriptive themes and frequencies do not establish causal mechanisms.",
      ].join("\n"),
      interpretations:
        speculativeInsights.length > 0
          ? speculativeInsights
              .map(
                (i) =>
                  `• [${i.canonicalCategory.replace(/_/g, " ")}] ${i.title}: ${i.description} (${i.confidence_explanation})`
              )
              .join("\n")
          : "No AI interpretations or unverified hypotheses generated yet.",
      recommendations:
        themes.length > 0
          ? themes
              .slice(0, 3)
              .map(
                (t, i) =>
                  `${i + 1}. Investigate and design targeted follow-ups around "${t.name}" (${t.respondent_percentage}% prevalence).`
              )
              .join("\n")
          : "1. Collect additional responses across planned research dimensions before finalizing recommendations.",
      appendices:
        evidenceRows.length > 0
          ? evidenceRows
              .slice(0, 14)
              .map((e) => `• [${e.respondent_code} · ${e.theme_name}]: "${e.quote}"`)
              .join("\n")
          : "No verbatim supporting quotes linked yet.",
    };

    sections = activeCatalog.map((spec, idx) => ({
      key: spec.key,
      title: `${idx + 1}. ${spec.label}`,
      content: contentMap[spec.key],
    }));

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
      sectionCount: sections.length,
      provider: provider ?? "demo",
      model: model ?? "demo-report-synthesizer",
    },
  });

  return { reportId, simulated, provider, model };
}

export const ReportGenerationService = {
  generateResearchReportWithStats,
  REPORT_SECTION_CATALOG,
};
