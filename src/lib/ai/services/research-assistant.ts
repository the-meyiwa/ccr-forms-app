import { z } from "zod";
import { getDb } from "@/lib/db/sqlite";
import { getFullProject } from "@/lib/db/projects";
import { executeStructuredAi, recordAiUsage } from "../provider";
import { generateResearchBlueprint } from "./question-generation";
import { computeResearchCoverageAndComparison } from "./analysis-and-reports";
import { normalizeInsightCategory, type AssistantActionProposal } from "@/types/domain";

const assistantReplySchema = z.object({
  reply: z.string().min(4),
  proposed_action: z
    .object({
      action_type: z.enum([
        "create_project",
        "add_questions",
        "update_collection_mode",
        "update_research_config",
        "generate_report",
      ]),
      summary: z.string().min(4),
      payload: z.record(z.string(), z.unknown()),
    })
    .nullable()
    .default(null),
});

export interface AssistantTurnResult {
  reply: string;
  proposedAction: AssistantActionProposal | null;
  simulated: boolean;
  provider?: string;
  model?: string;
}

export async function runResearchAssistantTurn(params: {
  workspaceId: string;
  projectId: string | null;
  userMessage: string;
  recentHistory: Array<{ role: string; content: string }>;
}): Promise<AssistantTurnResult> {
  const db = await getDb();
  const projectContext = params.projectId
    ? await getFullProject(params.projectId, params.workspaceId)
    : null;

  const workspaceProjects = await db.queryAll(
    `SELECT p.id, p.title, p.status, p.collection_mode,
            (SELECT COUNT(*) FROM submissions s WHERE s.project_id = p.id) as responses
     FROM projects p
     WHERE p.workspace_id = ?
     ORDER BY p.updated_at DESC
     LIMIT 10`,
    params.workspaceId
  );

  let projectStats: Record<string, unknown> | null = null;
  let evidenceSamples: Array<{
    respondent_code: string;
    submission_id: string;
    category: string;
    finding_type: string;
    quote: string;
  }> = [];

  if (projectContext) {
    const pid = projectContext.project.id;
    const subCntRow = await db.queryOne<{ c: number }>(
      "SELECT COUNT(*) as c FROM submissions WHERE project_id = ?",
      pid
    );
    const themes = await db.queryAll(
      "SELECT id, name, description, frequency_count, respondent_percentage FROM themes WHERE project_id = ? AND is_excluded = 0 AND merged_into_id IS NULL ORDER BY frequency_count DESC",
      pid
    );
    const insights = await db.queryAll(
      "SELECT category, title, description, confidence_level, is_verified FROM ai_insights WHERE project_id = ? ORDER BY created_at DESC LIMIT 12",
      pid
    );

    // Evidence-aware context: pull actual verbatim respondent quotes & finding provenance
    const findingRows = await db.queryAll(
      `SELECT ef.submission_id, ef.finding_type, ef.normalized_category, ef.evidence_quote, ef.content, r.anonymous_code
       FROM extracted_findings ef
       JOIN submissions s ON s.id = ef.submission_id
       JOIN respondents r ON r.id = s.respondent_id
       WHERE ef.project_id = ?
       ORDER BY ef.created_at DESC
       LIMIT 24`,
      pid
    );

    evidenceSamples = findingRows.map((f) => ({
      respondent_code: String(f.anonymous_code),
      submission_id: String(f.submission_id),
      category: String(f.normalized_category),
      finding_type: String(f.finding_type),
      quote: String(f.evidence_quote || f.content),
    }));

    const clarifiedContext = await db.queryAll(
      `SELECT sc.provenance_type, sc.category, sc.description, sc.evidence_quote, r.anonymous_code
       FROM session_context sc
       JOIN collection_sessions cs ON cs.id = sc.session_id
       JOIN respondents r ON r.id = cs.respondent_id
       WHERE cs.project_id = ?
       ORDER BY sc.created_at DESC
       LIMIT 16`,
      pid
    );

    const [coverageSummary, recentReports] = await Promise.all([
      computeResearchCoverageAndComparison(pid),
      db.queryAll(
        "SELECT id, title, status, version, created_at FROM reports WHERE project_id = ? ORDER BY version DESC LIMIT 5",
        pid
      ),
    ]);

    projectStats = {
      project: {
        id: pid,
        title: projectContext.project.title,
        status: projectContext.project.status,
        collection_mode: projectContext.project.collection_mode,
        description: projectContext.project.description,
      },
      objectives: projectContext.objectives.map((o) => o.title),
      dimensions: projectContext.dimensions.map((d) => ({
        name: d.name,
        priority: d.priority,
      })),
      questions: projectContext.questions.map((q) => ({
        id: q.id,
        type: q.type,
        title: q.title,
        required: q.required,
      })),
      response_count: Number(subCntRow?.c ?? 0),
      themes,
      insights: insights.map((i) => ({
        ...i,
        category: normalizeInsightCategory(String(i.category)),
      })),
      research_coverage: coverageSummary.dimensionCoverage,
      emergent_themes: coverageSummary.emergentThemes,
      previous_reports: recentReports,
      verbatim_evidence: evidenceSamples,
      conversational_context_provenance: clarifiedContext.map((c) => ({
        respondent_code: String(c.anonymous_code),
        provenance: String(c.provenance_type),
        category: String(c.category),
        description: String(c.description),
        quote: String(c.evidence_quote),
      })),
    };
  }

  const lower = params.userMessage.toLowerCase();

  const wantsNewProject =
    /\b(create|build|design|draft|make|generate)\b/.test(lower) &&
    /\b(survey|form|study|questionnaire|interview|project)\b/.test(lower) &&
    !/\b(add question|add a question|convert this|change this|report)\b/.test(lower);

  if (wantsNewProject) {
    const { blueprint, simulated, provider, model } =
      await generateResearchBlueprint(params.userMessage);
    const totalQuestions = blueprint.sections.reduce(
      (acc, s) => acc + s.questions.length,
      0
    );
    return {
      reply: `I've drafted a research configuration and form blueprint for **"${blueprint.title}"** covering ${blueprint.dimensions.length} research dimensions (${blueprint.dimensions
        .map((d) => d.name)
        .join(", ")}) and ${totalQuestions} structured questions.\n\nReview the proposed draft below — you can edit the title, adjust questions, switch collection mode, and save it as a draft project when ready. Nothing is published until you explicitly confirm.`,
      proposedAction: {
        action_type: "create_project",
        summary: `Create draft project "${blueprint.title}" (${totalQuestions} questions, ${blueprint.dimensions.length} dimensions)`,
        payload: blueprint as unknown as Record<string, unknown>,
      },
      simulated,
      provider,
      model,
    };
  }

  const live = await executeStructuredAi({
    service: "ResearchAssistantService",
    task: "research_assistant",
    systemPrompt: `You are CCR Forms' AI Research Assistant — a rigorous, evidence-aware research collaborator.
Rules:
1. Review and improve existing form questions (spot leading wording, double-barreled questions, missing probes).
2. When answering questions about collected responses, themes, or insights, ALWAYS ground conclusions in the provided project data, cite specific respondent codes (e.g., [RESP-1001]) and verbatim quotes from verbatim_evidence or conversational_context_provenance, and clearly distinguish:
   - Explicit respondent statements
   - Clarified respondent statements
   - Observed patterns
   - AI-generated interpretations
   - Unverified hypotheses
3. Never fabricate respondent counts, statistics, or quotes.
4. Provide actionable research recommendations backed by evidence when relevant: identify underexplored dimensions from research_coverage, unexpected emergent_themes, potential sources of bias/leading wording, contradictions in conversational_context_provenance, and where additional respondents or follow-up questions would strengthen the dataset.
5. Propose typed, validated application actions ONLY when helpful (NEVER publish or mutate without explicit user confirmation):
   * "add_questions": payload { project_id, questions: [{ type, title, description, required, options }] }
   * "update_collection_mode": payload { project_id, collection_mode: "form_only"|"conversational_only"|"both", default_interface: "form"|"conversational" }
   * "update_research_config": payload { project_id, add_objectives?: [{ title, description }], add_dimensions?: [{ name, description, priority: "required"|"optional"|"exploratory", exploration_prompts?: string[] }] }
   * "generate_report": payload { project_id }
Return ONLY JSON: { "reply": string, "proposed_action": { "action_type": ..., "summary": ..., "payload": ... } | null }`,
    userPrompt: JSON.stringify({
      workspace_projects: workspaceProjects,
      active_project_context: projectStats,
      recent_messages: params.recentHistory.slice(-6),
      user_request: params.userMessage,
    }),
    schema: assistantReplySchema,
    temperature: 0.3,
    maxTokens: 1600,
  });

  if (live) {
    return {
      reply: live.data.reply,
      proposedAction: live.data.proposed_action,
      simulated: false,
      provider: live.provider,
      model: live.model,
    };
  }

  recordAiUsage({
    service: "ResearchAssistantService",
    task: "research_assistant",
    provider: "demo",
    model: "demo-research-assistant",
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    latencyMs: 12,
    simulated: true,
    fallbackUsed: false,
    status: "ok",
    timestamp: new Date().toISOString(),
  });

  if (projectContext && /\b(report|synthesize|write report|generate report)\b/.test(lower)) {
    return {
      reply: `I can generate a full 13-section structured research report for **"${projectContext.project.title}"** separating explicit statements, clarified details, statistical summaries, AI interpretations, and unverified hypotheses. Confirm the action below to generate it.`,
      proposedAction: {
        action_type: "generate_report",
        summary: `Generate 13-section research report for "${projectContext.project.title}"`,
        payload: { project_id: projectContext.project.id },
      },
      simulated: true,
      provider: "demo",
      model: "demo-research-assistant",
    };
  }

  if (
    projectContext &&
    /\b(convert|switch|enable|turn on|conversational|both modes|respondent choice)\b/.test(
      lower
    )
  ) {
    const wantsBoth = /\b(both|choice)\b/.test(lower);
    const mode = wantsBoth ? "both" : "conversational_only";
    return {
      reply: `Switching **"${projectContext.project.title}"** to **${
        wantsBoth ? "Respondent Choice (Form + Conversational)" : "Conversational Collection"
      }** will let respondents interact with the adaptive AI interviewer while preserving your existing form structure. Confirm below to update collection settings.`,
      proposedAction: {
        action_type: "update_collection_mode",
        summary: `Update collection mode of "${projectContext.project.title}" to ${mode.replace(
          /_/g,
          " "
        )}`,
        payload: {
          project_id: projectContext.project.id,
          collection_mode: mode,
          default_interface: "conversational",
        },
      },
      simulated: true,
      provider: "demo",
      model: "demo-research-assistant",
    };
  }

  if (
    projectContext &&
    /\b(add question|suggest.*question|missing question|improve.*form|review.*form)\b/.test(
      lower
    )
  ) {
    const existingCount = projectContext.questions.length;
    const suggested = [
      {
        type: "long_text",
        title: "Can you share one concrete recent example that illustrates your experience?",
        description: "Anchors abstract ratings in verifiable behavioural evidence.",
        required: false,
        options: [],
      },
      {
        type: "linear_scale",
        title: "How confident are you that current support options address your needs?",
        description: "1 = Not at all confident, 5 = Very confident",
        required: false,
        options: [],
        validation: {
          scaleMin: 1,
          scaleMax: 5,
          scaleMinLabel: "Not confident",
          scaleMaxLabel: "Very confident",
        },
      },
    ];
    return {
      reply: `I reviewed **"${projectContext.project.title}"** (${existingCount} current questions, ${projectContext.dimensions.length} research dimensions).\n\n**Methodological suggestions:**\n- Pair closed-ended rating items with at least one concrete incident probe to avoid vague generalities.\n- Ensure sensitive or conditional follow-ups remain optional.\n\nI prepared 2 balanced questions you can append directly to the form below.`,
      proposedAction: {
        action_type: "add_questions",
        summary: `Add 2 methodological questions to "${projectContext.project.title}"`,
        payload: {
          project_id: projectContext.project.id,
          questions: suggested,
        },
      },
      simulated: true,
      provider: "demo",
      model: "demo-research-assistant",
    };
  }

  if (projectStats) {
    const themes = (projectStats.themes as Array<Record<string, unknown>>) ?? [];
    const insights = (projectStats.insights as Array<Record<string, unknown>>) ?? [];
    const respCount = Number(projectStats.response_count ?? 0);

    const themeLines =
      themes.length > 0
        ? themes
            .map(
              (t) =>
                `- **${t.name}** — ${t.frequency_count} mentions (${t.respondent_percentage}%)`
            )
            .join("\n")
        : "- No themes processed yet. Run Response Processing in the project's Insights tab.";

    const insightLines =
      insights.length > 0
        ? insights
            .slice(0, 5)
            .map((i) => `- *[${String(i.category).replace(/_/g, " ")}]* ${i.title}`)
            .join("\n")
        : "- No insights generated yet.";

    const quoteLines =
      evidenceSamples.length > 0
        ? evidenceSamples
            .slice(0, 3)
            .map((e) => `- **[${e.respondent_code}]** (${e.category}): "${e.quote}"`)
            .join("\n")
        : "- No extracted verbatim quotes yet.";

    return {
      reply: `Here is the current evidence-grounded overview for **"${projectContext!.project.title}"** (**${respCount} submissions**):\n\n**Recurring Themes:**\n${themeLines}\n\n**Epistemically Separated Findings:**\n${insightLines}\n\n**Supporting Respondent Statements:**\n${quoteLines}\n\nAsk me to *add missing questions*, *switch to conversational mode*, or *generate a research report* to take action directly.`,
      proposedAction: null,
      simulated: true,
      provider: "demo",
      model: "demo-research-assistant",
    };
  }

  const summaryList = workspaceProjects
    .map(
      (p) =>
        `- **${p.title}** (${p.status}, ${String(p.collection_mode).replace(
          /_/g,
          " "
        )}, ${p.responses} responses)`
    )
    .join("\n");

  return {
    reply: `I have context on your **${workspaceProjects.length} workspace project(s)**:\n${
      summaryList || "- No projects yet."
    }\n\nYou can ask me to:\n1. **Create a new survey or conversational study** (e.g. *"Create a survey to understand why students struggle academically"*)\n2. **Select a project above** to review its questions, query collected responses with verbatim evidence citations, or generate a 13-section research report.`,
    proposedAction: null,
    simulated: true,
    provider: "demo",
    model: "demo-research-assistant",
  };
}

export const ResearchAssistantService = {
  runResearchAssistantTurn,
};
