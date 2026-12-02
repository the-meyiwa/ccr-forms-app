import { z } from "zod";
import { executeStructuredAi, recordAiUsage } from "../provider";
import {
  compactSessionContext,
  contextAdditionSchema,
  groundContextAdditions,
  matchDimensionByKeywords,
  mergeDimensionCoverage,
  selectNextUncoveredDimension,
} from "./context-management";
import type {
  CoverageLevel,
  ProjectSettings,
  ResearchDimension,
  ResearchObjective,
  SessionContextItem,
} from "@/types/domain";

const interviewTurnSchema = z.object({
  assistant_message: z.string().min(5),
  is_clarification: z.boolean().default(false),
  should_conclude: z.boolean().default(false),
  target_dimension_id: z.string().nullable().optional(),
  context_additions: z.array(contextAdditionSchema).default([]),
  coverage_updates: z
    .record(z.string(), z.enum(["not_explored", "low", "medium", "high"]))
    .default({}),
  session_summary: z.string().optional(),
});

export type InterviewTurnResult = z.infer<typeof interviewTurnSchema> & {
  simulated: boolean;
  provider?: string;
  model?: string;
  fallbackUsed?: boolean;
};

export interface InterviewTurnInput {
  projectTitle: string;
  projectDescription: string;
  settings: ProjectSettings;
  objectives: ResearchObjective[];
  dimensions: ResearchDimension[];
  existingContext: SessionContextItem[];
  currentCoverage: Record<string, CoverageLevel>;
  recentMessages: Array<{ role: string; content: string; is_clarification?: boolean }>;
  latestRespondentMessage: string;
  turnCount: number;
}

export function buildOpeningMessage(params: {
  projectTitle: string;
  objectives: ResearchObjective[];
  dimensions: ResearchDimension[];
  tone: ProjectSettings["conversation_tone"];
}): { message: string; dimensionId: string | null } {
  const firstDim = params.dimensions[0];
  const objText = params.objectives[0]?.title
    ? `to ${params.objectives[0].title.toLowerCase()}`
    : `to better understand your perspective on "${params.projectTitle}"`;

  const greeting =
    params.tone === "warm_empathetic"
      ? "Hello — thank you for taking a few minutes to speak with me."
      : params.tone === "concise_direct"
      ? "Hello. Thanks for participating in this brief research interview."
      : "Welcome. Thank you for participating in this research interview.";

  const starterQ =
    firstDim?.exploration_prompts?.[0] ||
    (firstDim
      ? `To start, could you share your main experience regarding ${firstDim.name.toLowerCase()}?`
      : `To start, what stands out most to you about ${params.projectTitle.toLowerCase()}?`);

  return {
    message: `${greeting} I'm the CCR Forms AI research interviewer, and I'm here ${objText}. There are no right or wrong answers — feel free to reply in your own words.\n\n${starterQ}`,
    dimensionId: firstDim?.id ?? null,
  };
}

function simulateAdaptiveInterviewTurn(
  input: InterviewTurnInput
): InterviewTurnResult {
  const msg = input.latestRespondentMessage.trim();
  const lower = msg.toLowerCase();
  const quote = msg.length > 180 ? `${msg.slice(0, 177)}...` : msg;

  const coverage: Record<string, CoverageLevel> = { ...input.currentCoverage };
  for (const d of input.dimensions) {
    if (!coverage[d.id]) coverage[d.id] = "not_explored";
  }

  const additions: z.infer<typeof contextAdditionSchema>[] = [];
  const matchedDim =
    matchDimensionByKeywords(msg, input.dimensions) ??
    selectNextUncoveredDimension(input.dimensions, coverage) ??
    input.dimensions[0];

  if (matchedDim) {
    const prev = coverage[matchedDim.id] ?? "not_explored";
    coverage[matchedDim.id] =
      prev === "not_explored"
        ? msg.length > 75
          ? "medium"
          : "low"
        : prev === "low"
        ? "medium"
        : "high";
  }

  const lastAssistant = [...input.recentMessages]
    .reverse()
    .find((m) => m.role === "assistant");
  const isClarified = Boolean(lastAssistant?.is_clarification) || input.turnCount > 1;

  const looksNegative =
    /\b(hard|difficult|struggle|problem|issue|frustrat|never|can't|cannot|don't|dont|miss|slow|fast|stress|overwhelm|busy|work|tired|bad|confus|delay|procrastin)\b/.test(
      lower
    );

  additions.push({
    category: looksNegative ? "challenge" : "reported_experience",
    description:
      msg.length > 110
        ? `Respondent explicitly reported: ${msg.slice(0, 110)}...`
        : `Respondent explicitly reported: ${msg}`,
    evidence_quote: quote,
    provenance_type: isClarified ? "clarified_detail" : "explicit_report",
    confidence: "high",
    dimension_id: matchedDim?.id ?? null,
  });

  const hasTension =
    /\b(but|however|although|yet|even though)\b/.test(lower) && msg.length > 35;
  if (hasTension) {
    additions.push({
      category: "potential_interpretation",
      description:
        "Respondent described a contrast between capability/intent and observed outcome — worth gentle clarification rather than assuming cause.",
      evidence_quote: quote,
      provenance_type: "potential_interpretation",
      confidence: "exploratory",
      dimension_id: matchedDim?.id ?? null,
    });
  }

  const requiredDims = input.dimensions.filter((d) => d.priority === "required");
  const requiredCovered =
    requiredDims.length > 0 &&
    requiredDims.every(
      (d) => coverage[d.id] === "medium" || coverage[d.id] === "high"
    );
  const reachedLimit = input.turnCount >= input.settings.max_turns;
  const userWantsToStop = /\b(that's all|nothing else|i'm done|done|no more|finish|wrap up)\b/.test(
    lower
  );

  if (reachedLimit || userWantsToStop || (requiredCovered && input.turnCount >= 4)) {
    recordAiUsage({
      service: "InterviewService",
      task: "interview",
      provider: "demo",
      model: "demo-adaptive-engine",
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      latencyMs: 12,
      simulated: true,
      fallbackUsed: false,
      status: "ok",
      timestamp: new Date().toISOString(),
    });
    return {
      assistant_message:
        "Thank you for sharing those details so openly. Your perspective has given us clear insight across the key areas of this study. Your full responses have been saved verbatim — we appreciate your time!",
      is_clarification: false,
      should_conclude: true,
      target_dimension_id: null,
      context_additions: additions,
      coverage_updates: coverage,
      session_summary: `Respondent completed ${input.turnCount} conversational turns covering ${Object.values(coverage).filter((v) => v !== "not_explored").length} research dimensions.`,
      simulated: true,
      provider: "demo",
      model: "demo-adaptive-engine",
      fallbackUsed: false,
    };
  }

  let nextMessage = "";
  let isClarification = false;
  let targetDimId = matchedDim?.id ?? null;

  if (
    /\b(lecturer|teacher|professor|class|lecture|teach)\b/.test(lower) &&
    /\b(understand|follow|lost|hard|confus|problem)\b/.test(lower)
  ) {
    isClarification = true;
    nextMessage =
      "When it's difficult to follow in class, is it mostly the pace of delivery, the way concepts are explained, or missing worked examples that makes it hardest?";
  } else if (
    /\b(procrastin|exam|deadline|last minute|rarely feel like|put off|delay)\b/.test(lower)
  ) {
    isClarification = true;
    nextMessage =
      "Would you say waiting until deadlines approach happens mainly because getting started feels overwhelming, other responsibilities compete for your time, or deadlines provide the urgency you need?";
  } else if (/\b(work|job|shift|money|financ|commut|family|rent)\b/.test(lower)) {
    isClarification = true;
    nextMessage =
      "Thank you for noting those outside commitments. Roughly how much time do they take each week, and which parts of your routine or support options get squeezed the most?";
  } else if (msg.split(/\s+/).length < 7) {
    isClarification = true;
    nextMessage =
      "Could you share a brief concrete example of when that came up recently? Even one specific situation helps us understand the context accurately.";
  } else {
    const nextUncovered = selectNextUncoveredDimension(
      input.dimensions,
      coverage,
      matchedDim?.id
    );

    if (nextUncovered) {
      targetDimId = nextUncovered.id;
      const prompt =
        nextUncovered.exploration_prompts?.[0] ||
        `How has ${nextUncovered.name.toLowerCase()} played a role in your experience?`;
      nextMessage = `That gives helpful context — thank you. Shifting slightly to ${nextUncovered.name.toLowerCase()}: ${prompt}`;
    } else {
      isClarification = true;
      nextMessage =
        "What is one practical change or support that you think would have made the biggest positive difference in the situation you just described?";
    }
  }

  recordAiUsage({
    service: "InterviewService",
    task: "interview",
    provider: "demo",
    model: "demo-adaptive-engine",
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    latencyMs: 10,
    simulated: true,
    fallbackUsed: false,
    status: "ok",
    timestamp: new Date().toISOString(),
  });

  return {
    assistant_message: nextMessage,
    is_clarification: isClarification,
    should_conclude: false,
    target_dimension_id: targetDimId,
    context_additions: additions,
    coverage_updates: coverage,
    simulated: true,
    provider: "demo",
    model: "demo-adaptive-engine",
    fallbackUsed: false,
  };
}

export async function runInterviewTurn(
  input: InterviewTurnInput
): Promise<InterviewTurnResult> {
  const compactContext = compactSessionContext(input.existingContext, 12);
  const recentWindow = input.recentMessages.slice(-8);
  const validDimIds = new Set(input.dimensions.map((d) => d.id));

  const systemPrompt = `You are the CCR Forms AI Research Interviewer (InterviewService).
Rules:
1. Never manipulate, diagnose, or lead the respondent. Be transparent, neutral, and respectful.
2. Ask ONE concise, clear, natural follow-up question tailored to what the respondent actually said.
3. Clarify vague or contradictory statements instead of assuming intent (set is_clarification=true when probing for clarification).
4. Strictly separate explicit respondent reports ("explicit_report"), clarified answers to follow-up probes ("clarified_detail"), contradictions/uncertainties, and tentative hypotheses ("potential_interpretation").
5. Never fabricate quotes — evidence_quote MUST be a direct verbatim excerpt from the respondent's latest message.
6. Set should_conclude=true politely when required dimensions have medium/high coverage OR turnCount >= max_turns (${input.settings.max_turns}) OR respondent signals they are done.
7. Tone: ${input.settings.conversation_tone}.
Return ONLY valid JSON matching:
{
  "assistant_message": string,
  "is_clarification": boolean,
  "should_conclude": boolean,
  "target_dimension_id": string | null,
  "context_additions": [{ "category": "reported_experience|expressed_attitude|motivation|behavioural_pattern|challenge|preference|circumstance|contradiction|uncertainty|potential_interpretation", "description": "...", "evidence_quote": "...", "provenance_type": "explicit_report|clarified_detail|potential_interpretation|contradiction|uncertainty", "confidence": "high|medium|low|exploratory", "dimension_id": string | null }],
  "coverage_updates": { "<dimension_id>": "not_explored|low|medium|high" },
  "session_summary": string (optional, include when should_conclude=true)
}`;

  const userPrompt = JSON.stringify({
    project: {
      title: input.projectTitle,
      description: input.projectDescription,
      target_group: input.settings.target_respondent_group,
      completion_criteria: input.settings.completion_criteria,
    },
    objectives: input.objectives.map((o) => ({
      title: o.title,
      description: o.description,
    })),
    dimensions: input.dimensions.map((d) => ({
      id: d.id,
      name: d.name,
      priority: d.priority,
      description: d.description,
    })),
    current_coverage: input.currentCoverage,
    structured_session_context: compactContext,
    recent_turns: recentWindow,
    turn_count: input.turnCount,
    max_turns: input.settings.max_turns,
    latest_respondent_message: input.latestRespondentMessage,
  });

  const live = await executeStructuredAi({
    service: "InterviewService",
    task: "interview",
    systemPrompt,
    userPrompt,
    schema: interviewTurnSchema,
    temperature: 0.4,
    maxTokens: 1400,
  });

  if (live) {
    const groundedAdditions = groundContextAdditions(
      live.data.context_additions,
      input.latestRespondentMessage,
      validDimIds
    );
    const mergedCoverage = mergeDimensionCoverage(
      input.currentCoverage,
      live.data.coverage_updates,
      input.dimensions
    );
    const targetDimId =
      live.data.target_dimension_id &&
      validDimIds.has(live.data.target_dimension_id)
        ? live.data.target_dimension_id
        : null;

    return {
      ...live.data,
      target_dimension_id: targetDimId,
      context_additions: groundedAdditions,
      coverage_updates: mergedCoverage,
      simulated: false,
      provider: live.provider,
      model: live.model,
      fallbackUsed: live.fallbackUsed,
    };
  }

  return simulateAdaptiveInterviewTurn(input);
}

export const InterviewService = {
  buildOpeningMessage,
  runInterviewTurn,
};
