import { z } from "zod";
import { getDb } from "@/lib/db/sqlite";
import { getFullProject } from "@/lib/db/projects";
import { callStructuredAi, recordAiUsage } from "../provider";
import { generateResearchBlueprint } from "./question-generation";
import type { AssistantActionProposal } from "@/types/domain";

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
}

export async function runResearchAssistantTurn(params: {
  workspaceId: string;
  projectId: string | null;
  userMessage: string;
  recentHistory: Array<{ role: string; content: string }>;
}): Promise<AssistantTurnResult> {
  const db = getDb();
  const projectContext = params.projectId
    ? getFullProject(params.projectId, params.workspaceId)
    : null;

  // Gather compact workspace/project stats strictly scoped to params.workspaceId
  const workspaceProjects = db
    .prepare(
      `SELECT p.id, p.title, p.status, p.collection_mode,
              (SELECT COUNT(*) FROM submissions s WHERE s.project_id = p.id) as responses
       FROM projects p
       WHERE p.workspace_id = ?
       ORDER BY p.updated_at DESC
       LIMIT 10`
    )
    .all(params.workspaceId) as Array<Record<string, unknown>>;

  let projectStats: Record<string, unknown> | null = null;
  if (projectContext) {
    const subCount = (
      db
        .prepare("SELECT COUNT(*) as c FROM submissions WHERE project_id = ?")
        .get(projectContext.project.id) as { c: number }
    ).c;
    const themes = db
      .prepare(
        "SELECT name, frequency_count, respondent_percentage FROM themes WHERE project_id = ? AND is_excluded = 0"
      )
      .all(projectContext.project.id) as Array<Record<string, unknown>>;
    const insights = db
      .prepare(
        "SELECT category, title, description FROM ai_insights WHERE project_id = ? LIMIT 8"
      )
      .all(projectContext.project.id) as Array<Record<string, unknown>>;

    projectStats = {
      project: {
        id: projectContext.project.id,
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
      response_count: subCount,
      themes,
      insights,
    };
  }

  const lower = params.userMessage.toLowerCase();

  // Check if user wants to create a new project/survey/form — use Blueprint generator for rich structured draft
  const wantsNewProject =
    /\b(create|build|design|draft|make|generate)\b/.test(lower) &&
    /\b(survey|form|study|questionnaire|interview|project)\b/.test(lower) &&
    !(/\b(add question|add a question|convert this|change this|report)\b/.test(lower));

  if (wantsNewProject) {
    const { blueprint, simulated } = await generateResearchBlueprint(params.userMessage);
    const totalQuestions = blueprint.sections.reduce(
      (acc, s) => acc + s.questions.length,
      0
    );
    return {
      reply: `I've drafted a research configuration and form blueprint for **"${blueprint.title}"** covering ${blueprint.dimensions.length} research dimensions (${blueprint.dimensions.map((d) => d.name).join(", ")}) and ${totalQuestions} structured questions.\n\nReview the proposed draft below — you can edit the title, adjust questions, switch collection mode, and save it as a draft project when ready. Nothing is published until you explicitly confirm.`,
      proposedAction: {
        action_type: "create_project",
        summary: `Create draft project "${blueprint.title}" (${totalQuestions} questions, ${blueprint.dimensions.length} dimensions)`,
        payload: blueprint as unknown as Record<string, unknown>,
      },
      simulated,
    };
  }

  // Try live LLM for general research assistance, analysis, review, or project modifications
  const live = await callStructuredAi({
    service: "ResearchAssistantService",
    systemPrompt: `You are CCR Forms' AI Research Assistant — a rigorous, concise research collaborator.
You can:
- Review and improve existing form questions (spot leading wording, double-barreled questions, missing probes).
- Answer questions about collected responses, themes, and insights strictly using provided project data (never fabricate numbers or quotes).
- Propose typed, validated application actions (NEVER publish without explicit user confirmation):
  * "add_questions": payload { project_id, questions: [{ type, title, description, required, options }] }
  * "update_collection_mode": payload { project_id, collection_mode: "form_only"|"conversational_only"|"both", default_interface: "form"|"conversational" }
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
    maxTokens: 1500,
  });

  if (live) {
    return {
      reply: live.data.reply,
      proposedAction: live.data.proposed_action,
      simulated: false,
    };
  }

  // Deterministic high-utility fallback when AI_API_KEY is not configured
  recordAiUsage({
    service: "ResearchAssistantService",
    model: "demo-research-assistant",
    promptTokens: 0,
    completionTokens: 0,
    latencyMs: 12,
    simulated: true,
    timestamp: new Date().toISOString(),
  });

  // Project-scoped actions in demo mode
  if (projectContext && /\b(report|synthesize|write report|generate report)\b/.test(lower)) {
    return {
      reply: `I can generate a full 13-section structured research report for **"${projectContext.project.title}"** separating reported findings, statistical summaries, and unverified hypotheses. Confirm the action below to generate it.`,
      proposedAction: {
        action_type: "generate_report",
        summary: `Generate 13-section research report for "${projectContext.project.title}"`,
        payload: { project_id: projectContext.project.id },
      },
      simulated: true,
    };
  }

  if (
    projectContext &&
    /\b(convert|switch|enable|turn on|conversational|both modes|respondent choice)\b/.test(lower)
  ) {
    const wantsBoth = /\b(both|choice)\b/.test(lower);
    const mode = wantsBoth ? "both" : "conversational_only";
    return {
      reply: `Switching **"${projectContext.project.title}"** to **${wantsBoth ? "Respondent Choice (Form + Conversational)" : "Conversational Collection"}** will let respondents interact with the adaptive AI interviewer while preserving your existing form structure. Confirm below to update collection settings.`,
      proposedAction: {
        action_type: "update_collection_mode",
        summary: `Update collection mode of "${projectContext.project.title}" to ${mode.replace(/_/g, " ")}`,
        payload: {
          project_id: projectContext.project.id,
          collection_mode: mode,
          default_interface: "conversational",
        },
      },
      simulated: true,
    };
  }

  if (
    projectContext &&
    /\b(add question|suggest.*question|missing question|improve.*form|review.*form)\b/.test(lower)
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
    };
  }

  // Analysis / Q&A about collected data
  if (projectStats) {
    const themes = (projectStats.themes as Array<Record<string, unknown>>) ?? [];
    const insights = (projectStats.insights as Array<Record<string, unknown>>) ?? [];
    const respCount = Number(projectStats.response_count ?? 0);

    const themeLines =
      themes.length > 0
        ? themes
            .map((t) => `- **${t.name}** — ${t.frequency_count} mentions (${t.respondent_percentage}%)`)
            .join("\n")
        : "- No themes processed yet. Run Response Processing in the project's Insights tab.";

    const insightLines =
      insights.length > 0
        ? insights
            .slice(0, 4)
            .map((i) => `- *[${String(i.category).replace(/_/g, " ")}]* ${i.title}`)
            .join("\n")
        : "- No insights generated yet.";

    return {
      reply: `Here is the current evidence-grounded overview for **"${projectContext!.project.title}"** (**${respCount} submissions**):\n\n**Recurring Themes:**\n${themeLines}\n\n**Separated Findings & Interpretations:**\n${insightLines}\n\nAsk me to *add missing questions*, *switch to conversational mode*, or *generate a research report* to take action directly.`,
      proposedAction: null,
      simulated: true,
    };
  }

  // Workspace-level summary
  const summaryList = workspaceProjects
    .map(
      (p) =>
        `- **${p.title}** (${p.status}, ${String(p.collection_mode).replace(/_/g, " ")}, ${p.responses} responses)`
    )
    .join("\n");

  return {
    reply: `I have context on your **${workspaceProjects.length} workspace project(s)**:\n${summaryList || "- No projects yet."}\n\nYou can ask me to:\n1. **Create a new survey or conversational study** (e.g. *"Create a survey to understand why students struggle academically"*)\n2. **Select a project above** to review its questions, analyze collected responses, or generate a 13-section research report.`,
    proposedAction: null,
    simulated: true,
  };
}
