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
  InterviewLifecycleState,
  ProjectSettings,
  ResearchDimension,
  ResearchObjective,
  SessionContextItem,
} from "@/types/domain";

const interviewTurnSchema = z.object({
  assistant_message: z.string().min(5),
  decision: z
    .enum([
      "explore_current",
      "clarify_ambiguity",
      "investigate_contradiction",
      "explore_new_dimension",
      "conclude",
    ])
    .default("explore_current"),
  is_clarification: z.boolean().default(false),
  should_conclude: z.boolean().default(false),
  target_dimension_id: z.string().nullable().optional(),
  emergent_dimension: z.string().nullable().optional(),
  contradiction_detected: z
    .object({
      prior_statement: z.string(),
      new_statement: z.string(),
      clarification_needed: z.string(),
    })
    .nullable()
    .optional(),
  context_additions: z.array(contextAdditionSchema).default([]),
  coverage_updates: z
    .record(z.string(), z.enum(["not_explored", "low", "medium", "high"]))
    .default({}),
  session_summary: z.string().optional(),
});

export type InterviewTurnResult = z.infer<typeof interviewTurnSchema> & {
  lifecycleState: InterviewLifecycleState;
  simulated: boolean;
  provider?: string;
  model?: string;
  fallbackUsed?: boolean;
  escalated?: boolean;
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
  /** Number of respondent messages submitted so far (tracked separately from AI messages) */
  respondentTurnCount: number;
  /** Number of AI messages sent so far */
  aiTurnCount?: number;
}

/**
 * Guarantees that a concluding message NEVER leaves an unanswered question visible
 * to the respondent (Section 7.7 Interview Completion Correctness).
 */
export function ensureCleanClosingMessage(
  rawMessage: string,
  respondentTurnCount: number,
  exploredDimensionsCount: number
): string {
  const trimmed = rawMessage.trim();
  const hasQuestion = /\?\s*$/.test(trimmed) || trimmed.includes("?");

  if (!hasQuestion && trimmed.length >= 24) {
    return trimmed;
  }

  // Strip any trailing sentence that asks a question while preserving appreciative acknowledgment
  const sentences = trimmed
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.includes("?"));

  if (sentences.length > 0) {
    const cleaned = sentences.join(" ");
    if (cleaned.length >= 30) {
      return `${cleaned} Thank you for sharing your perspective — your responses have been saved verbatim and this interview is now complete.`;
    }
  }

  return `Thank you for taking the time to share your perspective across ${respondentTurnCount} thoughtful response${
    respondentTurnCount === 1 ? "" : "s"
  }${
    exploredDimensionsCount > 0
      ? ` covering ${exploredDimensionsCount} research area${
          exploredDimensionsCount === 1 ? "" : "s"
        }`
      : ""
  }. Your original statements have been saved verbatim, and this interview is now complete.`;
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
    message: `${greeting} I'm the CCR Forms AI research interviewer, here ${objText}. There are no right or wrong answers — reply in your own words.\n\n${starterQ}`,
    dimensionId: firstDim?.id ?? null,
  };
}

/**
 * Lightweight heuristic contradiction check against prior respondent context
 * (used both to select high-reasoning clarification routing and in offline/demo fallback).
 */
function detectPotentialContradiction(
  latestMessage: string,
  existingContext: SessionContextItem[]
): { priorStatement: string; reason: string } | null {
  const lower = latestMessage.toLowerCase();
  const priorExplicit = existingContext.filter(
    (c) => c.provenance_type === "explicit_report" || c.provenance_type === "clarified_detail"
  );

  const polarityPairs: Array<{ a: RegExp; b: RegExp; topic: string }> = [
    {
      a: /\b(regularly|every day|daily|always|consistent|often)\b/,
      b: /\b(only before|last minute|rarely|never|barely|cram|hardly ever)\b/,
      topic: "consistency/frequency",
    },
    {
      a: /\b(easy|clear|straightforward|helpful|supportive|satisfied)\b/,
      b: /\b(confusing|unclear|unhelpful|frustrating|lost|impossible|unsatisfied)\b/,
      topic: "perceived clarity/support",
    },
    {
      a: /\b(enjoy|love|prefer|want more|valuable)\b/,
      b: /\b(avoid|dislike|hate|waste of time|skip|pointless)\b/,
      topic: "attitude/engagement",
    },
  ];

  for (const prior of priorExplicit.slice(-6)) {
    const pLower = `${prior.description} ${prior.evidence_quote}`.toLowerCase();
    for (const pair of polarityPairs) {
      if (
        (pair.a.test(pLower) && pair.b.test(lower)) ||
        (pair.b.test(pLower) && pair.a.test(lower))
      ) {
        return {
          priorStatement: prior.evidence_quote || prior.description,
          reason: `Possible tension regarding ${pair.topic}`,
        };
      }
    }
  }
  return null;
}

function simulateAdaptiveInterviewTurn(
  input: InterviewTurnInput
): InterviewTurnResult {
  const msg = input.latestRespondentMessage.trim();
  const lower = msg.toLowerCase();
  const quote = msg.length > 180 ? `${msg.slice(0, 177)}...` : msg;
  const softMaxTurns = Math.max(2, input.settings.max_turns);
  const hardMaxTurns = softMaxTurns + 2;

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
  const isClarified = Boolean(lastAssistant?.is_clarification) && input.respondentTurnCount > 1;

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

  const contradiction = detectPotentialContradiction(msg, input.existingContext);
  if (contradiction) {
    additions.push({
      category: "contradiction",
      description: `Potential tension with earlier statement ("${contradiction.priorStatement.slice(
        0,
        90
      )}"): ${contradiction.reason}. Both original statements preserved pending clarification.`,
      evidence_quote: quote,
      provenance_type: "contradiction",
      confidence: "exploratory",
      dimension_id: matchedDim?.id ?? null,
    });
  }

  const hasInternalTension =
    /\b(but|however|although|yet|even though)\b/.test(lower) && msg.length > 35;
  if (hasInternalTension && !contradiction) {
    additions.push({
      category: "potential_interpretation",
      description:
        "Respondent described a contrast between expectations/intent and actual experience — worth neutral exploration without assuming cause.",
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
  const userWantsToStop = /\b(that's all|nothing else|i'm done|i am done|no more|finish|wrap up)\b/.test(
    lower
  );

  // Soft limit allows 1 extra turn ONLY to resolve an active contradiction; hard limit ALWAYS concludes cleanly
  const reachedHardLimit = input.respondentTurnCount >= hardMaxTurns;
  const reachedSoftLimit =
    input.respondentTurnCount >= softMaxTurns && !contradiction;
  const sufficientCoverage =
    requiredCovered && input.respondentTurnCount >= Math.min(4, softMaxTurns) && !contradiction;

  const exploredCount = Object.values(coverage).filter(
    (v) => v !== "not_explored"
  ).length;

  if (reachedHardLimit || reachedSoftLimit || userWantsToStop || sufficientCoverage) {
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
      assistant_message: ensureCleanClosingMessage(
        "Thank you for sharing those details so openly. Your perspective has given us clear, nuanced context across the study's key areas.",
        input.respondentTurnCount,
        exploredCount
      ),
      decision: "conclude",
      is_clarification: false,
      should_conclude: true,
      target_dimension_id: null,
      emergent_dimension: null,
      contradiction_detected: null,
      context_additions: additions,
      coverage_updates: coverage,
      session_summary: `Respondent completed ${input.respondentTurnCount} conversational turns covering ${exploredCount} research dimensions.`,
      lifecycleState: "completed",
      simulated: true,
      provider: "demo",
      model: "demo-adaptive-engine",
      fallbackUsed: false,
    };
  }

  let nextMessage = "";
  let isClarification = false;
  let decision: InterviewTurnResult["decision"] = "explore_current";
  let targetDimId = matchedDim?.id ?? null;

  if (contradiction) {
    isClarification = true;
    decision = "investigate_contradiction";
    nextMessage = `Earlier you mentioned "${contradiction.priorStatement.slice(
      0,
      85
    )}", and just now you described something that sounds a bit different. How do those two experiences fit together in practice for you?`;
  } else if (
    /\b(skill|career|practical|real[- ]world|why i picked|sold to me|relevance)\b/.test(
      lower
    )
  ) {
    isClarification = true;
    decision = "explore_current";
    nextMessage =
      "It sounds like you're looking for a clearer connection between what you learn and what it enables you to do afterward. Do you feel your current experience provides that connection, or where does the gap show up most clearly?";
  } else if (
    /\b(lecturer|teacher|professor|class|lecture|teach)\b/.test(lower) &&
    /\b(understand|follow|lost|hard|confus|problem)\b/.test(lower)
  ) {
    isClarification = true;
    decision = "clarify_ambiguity";
    nextMessage =
      "When it's difficult to follow in class, what usually triggers that disconnect — for example, how concepts are introduced, the pace, or something else in the session?";
  } else if (
    /\b(procrastin|exam|deadline|last minute|rarely feel like|put off|delay)\b/.test(lower)
  ) {
    isClarification = true;
    decision = "clarify_ambiguity";
    nextMessage =
      "When you notice yourself waiting until closer to deadlines, what tends to be happening beforehand that makes starting earlier harder?";
  } else if (/\b(work|job|shift|money|financ|commut|family|rent)\b/.test(lower)) {
    isClarification = true;
    decision = "explore_current";
    nextMessage =
      "Thank you for sharing those outside commitments. Which parts of your usual routine or available support feel most squeezed by them?";
  } else if (msg.split(/\s+/).length < 7) {
    isClarification = true;
    decision = "clarify_ambiguity";
    nextMessage =
      "Could you share a brief recent example of when that came up? Even one specific moment helps us capture your meaning accurately.";
  } else {
    const nextUncovered = selectNextUncoveredDimension(
      input.dimensions,
      coverage,
      matchedDim?.id
    );

    if (nextUncovered) {
      decision = "explore_new_dimension";
      targetDimId = nextUncovered.id;
      const prompt =
        nextUncovered.exploration_prompts?.[0] ||
        `How has ${nextUncovered.name.toLowerCase()} played a role in your experience?`;
      nextMessage = `That gives helpful context — thank you. Shifting to ${nextUncovered.name.toLowerCase()}: ${prompt}`;
    } else {
      isClarification = true;
      decision = "explore_current";
      nextMessage =
        "Looking back at what you've described, what single change or support would have made the most meaningful difference for you?";
    }
  }

  recordAiUsage({
    service: "InterviewService",
    task: isClarification ? "clarification" : "interview",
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
    decision,
    is_clarification: isClarification,
    should_conclude: false,
    target_dimension_id: targetDimId,
    emergent_dimension: null,
    contradiction_detected: contradiction
      ? {
          prior_statement: contradiction.priorStatement,
          new_statement: quote,
          clarification_needed: contradiction.reason,
        }
      : null,
    context_additions: additions,
    coverage_updates: coverage,
    lifecycleState: "awaiting_response",
    simulated: true,
    provider: "demo",
    model: "demo-adaptive-engine",
    fallbackUsed: false,
  };
}

export async function runInterviewTurn(
  input: InterviewTurnInput
): Promise<InterviewTurnResult> {
  const compactContext = compactSessionContext(input.existingContext, 14);
  const recentWindow = input.recentMessages.slice(-8);
  const validDimIds = new Set(input.dimensions.map((d) => d.id));
  const softMaxTurns = Math.max(2, input.settings.max_turns);
  const hardMaxTurns = softMaxTurns + 2;

  const potentialContradiction = detectPotentialContradiction(
    input.latestRespondentMessage,
    input.existingContext
  );
  const mustConcludeNow = input.respondentTurnCount >= hardMaxTurns;
  const nearSoftLimit = input.respondentTurnCount >= softMaxTurns;

  // Route contradiction/deep-clarification turns through "clarification" (Gemini 4 Neon high reasoning)
  const taskType = potentialContradiction ? "clarification" : "interview";

  const systemPrompt = `You are the CCR Forms AI Research Interviewer (InterviewService).
You are a skilled qualitative researcher — NOT a generic chatbot.

CORE INTERVIEWING DISCIPLINE:
1. SEMANTIC UNDERSTANDING: Interpret the underlying meaning, values, concerns, and unstated tensions behind what the respondent said — do not just echo keywords.
2. INVESTIGATIVE QUESTIONING: Reflect the respondent's point accurately and neutrally, identify what remains unknown, and ask ONE focused, open-ended, non-leading follow-up question. Never suggest answers or nudge the respondent.
3. ADAPTIVE STRATEGY: Decide intentionally among:
   - "explore_current": deepen an insightful or emotionally significant point just raised
   - "clarify_ambiguity": unpack a vague statement or ask for a concrete example
   - "investigate_contradiction": respectfully note tension between two statements and ask how they fit together (preserve BOTH original statements in context_additions)
   - "explore_new_dimension": transition naturally to an underexplored relevant research dimension
   - "conclude": close warmly when research objectives are meaningfully covered, respondent signals completion, or turn limit is reached
4. ETHICAL BOUNDARIES: Never diagnose, profile sensitive traits, or pretend to be human. Keep context temporary and project-scoped.
5. PROVENANCE SEPARATION: Every evidence_quote MUST be an exact verbatim substring from latest_respondent_message. Strictly classify each context_addition as "explicit_report", "clarified_detail", "contradiction", "uncertainty", or "potential_interpretation".
6. COMPLETION CORRECTNESS (CRITICAL):
   - When should_conclude=true (or when must_conclude_now=true), assistant_message MUST be a warm, complete closing statement with ZERO questions (NO question marks, NO new prompts).
   - Soft turn limit is ${softMaxTurns}; hard turn limit is ${hardMaxTurns}. Current respondent turn is ${input.respondentTurnCount}.
   ${
     mustConcludeNow
       ? "- HARD LIMIT REACHED: You MUST set should_conclude=true, decision='conclude', and provide a polite closing statement with NO question."
       : nearSoftLimit
       ? "- SOFT LIMIT REACHED: Set should_conclude=true UNLESS one brief clarification is essential to resolve a direct contradiction."
       : ""
   }
7. Tone: ${input.settings.conversation_tone}.

Return ONLY valid JSON matching:
{
  "assistant_message": string,
  "decision": "explore_current|clarify_ambiguity|investigate_contradiction|explore_new_dimension|conclude",
  "is_clarification": boolean,
  "should_conclude": boolean,
  "target_dimension_id": string | null,
  "emergent_dimension": string | null,
  "contradiction_detected": { "prior_statement": string, "new_statement": string, "clarification_needed": string } | null,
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
    respondent_turn_count: input.respondentTurnCount,
    soft_max_turns: softMaxTurns,
    hard_max_turns: hardMaxTurns,
    must_conclude_now: mustConcludeNow,
    potential_contradiction_hint: potentialContradiction,
    latest_respondent_message: input.latestRespondentMessage,
  });

  const live = await executeStructuredAi({
    service: "InterviewService",
    task: taskType,
    systemPrompt,
    userPrompt,
    schema: interviewTurnSchema,
    temperature: 0.35,
    maxTokens: 1500,
    reasoningEffort: potentialContradiction ? "high" : "medium",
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

    const exploredCount = Object.values(mergedCoverage).filter(
      (v) => v !== "not_explored"
    ).length;

    // Enforce completion invariant: hard limit or model conclusion ALWAYS yields a clean, question-free closing
    const shouldConclude =
      mustConcludeNow || live.data.should_conclude || live.data.decision === "conclude";

    const finalMessage = shouldConclude
      ? ensureCleanClosingMessage(
          live.data.assistant_message,
          input.respondentTurnCount,
          exploredCount
        )
      : live.data.assistant_message;

    return {
      ...live.data,
      assistant_message: finalMessage,
      decision: shouldConclude ? "conclude" : live.data.decision,
      should_conclude: shouldConclude,
      is_clarification: shouldConclude ? false : live.data.is_clarification,
      target_dimension_id: shouldConclude ? null : targetDimId,
      context_additions: groundedAdditions,
      coverage_updates: mergedCoverage,
      session_summary:
        live.data.session_summary ??
        (shouldConclude
          ? `Respondent completed ${input.respondentTurnCount} conversational turns covering ${exploredCount} research dimensions.`
          : undefined),
      lifecycleState: shouldConclude ? "completed" : "awaiting_response",
      simulated: false,
      provider: live.provider,
      model: live.model,
      fallbackUsed: live.fallbackUsed,
      escalated: live.escalated,
    };
  }

  return simulateAdaptiveInterviewTurn(input);
}

export const InterviewService = {
  buildOpeningMessage,
  runInterviewTurn,
  ensureCleanClosingMessage,
};
