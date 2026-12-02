import { z } from "zod";
import { executeStructuredAi, recordAiUsage } from "../provider";
import type {
  CoverageLevel,
  ResearchDimension,
  SessionContextItem,
} from "@/types/domain";

export const contextAdditionSchema = z.object({
  category: z.enum([
    "reported_experience",
    "expressed_attitude",
    "motivation",
    "behavioural_pattern",
    "challenge",
    "preference",
    "circumstance",
    "contradiction",
    "uncertainty",
    "potential_interpretation",
  ]),
  description: z.string().min(4),
  evidence_quote: z.string().min(2),
  provenance_type: z.enum([
    "explicit_report",
    "clarified_detail",
    "potential_interpretation",
    "contradiction",
    "uncertainty",
  ]),
  confidence: z.enum(["high", "medium", "low", "exploratory"]),
  dimension_id: z.string().nullable().optional(),
});

export type ContextAddition = z.infer<typeof contextAdditionSchema>;

const contextUpdateSchema = z.object({
  context_additions: z.array(contextAdditionSchema).default([]),
  coverage_updates: z
    .record(z.string(), z.enum(["not_explored", "low", "medium", "high"]))
    .default({}),
  needs_clarification: z.boolean().default(false),
  clarification_reason: z.string().nullable().default(null),
  recommended_next_dimension_id: z.string().nullable().default(null),
});

export type ContextUpdateResult = z.infer<typeof contextUpdateSchema> & {
  simulated: boolean;
  provider?: string;
  model?: string;
};

const COVERAGE_RANK: Record<CoverageLevel, number> = {
  not_explored: 0,
  low: 1,
  medium: 2,
  high: 3,
};

/**
 * Merges dimension coverage monotonically so explored dimensions never regress.
 */
export function mergeDimensionCoverage(
  current: Record<string, CoverageLevel>,
  updates: Record<string, CoverageLevel>,
  dimensions: ResearchDimension[]
): Record<string, CoverageLevel> {
  const merged: Record<string, CoverageLevel> = {};
  for (const d of dimensions) {
    merged[d.id] = current[d.id] ?? "not_explored";
  }
  for (const [dimId, level] of Object.entries(updates)) {
    const prev = merged[dimId] ?? "not_explored";
    if (COVERAGE_RANK[level] >= COVERAGE_RANK[prev]) {
      merged[dimId] = level;
    }
  }
  return merged;
}

/**
 * Produces a bounded, structured context snapshot to keep conversational prompts
 * grounded and token-efficient across long interviews.
 */
export function compactSessionContext(
  items: SessionContextItem[],
  maxItems = 14
): Array<{
  category: string;
  provenance: string;
  description: string;
  evidence_quote: string;
  dimension_id: string | null;
}> {
  return items.slice(-maxItems).map((c) => ({
    category: c.category,
    provenance: c.provenance_type,
    description: c.description,
    evidence_quote: c.evidence_quote,
    dimension_id: c.dimension_id,
  }));
}

/**
 * Ensures every context addition's quote is grounded in the actual respondent message
 * and never fabricated by a model.
 */
export function groundContextAdditions(
  additions: ContextAddition[],
  respondentMessage: string,
  validDimensionIds: Set<string>
): ContextAddition[] {
  const cleanMsg = respondentMessage.trim();
  const lowerMsg = cleanMsg.toLowerCase();
  const fallbackQuote =
    cleanMsg.length > 180 ? `${cleanMsg.slice(0, 177)}...` : cleanMsg;

  return additions.map((item) => {
    const quoteSnippet = item.evidence_quote.trim();
    const isVerbatim =
      quoteSnippet.length >= 4 &&
      lowerMsg.includes(quoteSnippet.slice(0, Math.min(24, quoteSnippet.length)).toLowerCase());

    const dimId =
      item.dimension_id && validDimensionIds.has(item.dimension_id)
        ? item.dimension_id
        : null;

    return {
      ...item,
      evidence_quote: isVerbatim ? quoteSnippet : fallbackQuote,
      dimension_id: dimId,
    };
  });
}

export function matchDimensionByKeywords(
  text: string,
  dimensions: ResearchDimension[]
): ResearchDimension | undefined {
  const lower = text.toLowerCase();
  let best: ResearchDimension | undefined;
  let bestScore = 0;

  for (const dim of dimensions) {
    const tokens = `${dim.name} ${dim.description}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 4);
    let score = 0;
    for (const tok of tokens) {
      if (lower.includes(tok)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = dim;
    }
  }
  return best;
}

export function selectNextUncoveredDimension(
  dimensions: ResearchDimension[],
  coverage: Record<string, CoverageLevel>,
  excludeDimensionId?: string | null
): ResearchDimension | undefined {
  return (
    dimensions.find(
      (d) =>
        d.id !== excludeDimensionId &&
        d.priority === "required" &&
        (coverage[d.id] === "not_explored" || coverage[d.id] === "low")
    ) ??
    dimensions.find(
      (d) =>
        d.id !== excludeDimensionId &&
        (coverage[d.id] === "not_explored" || !coverage[d.id])
    )
  );
}

/**
 * Standalone ContextManagementService update operation (task: "context_management").
 * Can be called directly for background session state extraction or verification.
 */
export async function updateSessionContext(params: {
  dimensions: ResearchDimension[];
  existingContext: SessionContextItem[];
  currentCoverage: Record<string, CoverageLevel>;
  latestRespondentMessage: string;
  previousAssistantWasClarification: boolean;
  turnCount: number;
}): Promise<ContextUpdateResult> {
  const validDimIds = new Set(params.dimensions.map((d) => d.id));
  const live = await executeStructuredAi({
    service: "ContextManagementService",
    task: "context_management",
    systemPrompt: `You are CCR Forms' ContextManagementService.
Analyze ONLY the latest respondent message relative to the research dimensions and prior session context.
Strictly distinguish:
- "explicit_report": directly stated by the respondent
- "clarified_detail": detail clarified in response to a follow-up probe
- "contradiction": tension or contradiction with a prior statement
- "uncertainty": ambiguity that merits polite clarification
- "potential_interpretation": tentative hypothesis (never treated as fact)
Every evidence_quote MUST be verbatim from latest_respondent_message.
Return ONLY valid JSON: { "context_additions": [...], "coverage_updates": { "<dimension_id>": "not_explored|low|medium|high" }, "needs_clarification": boolean, "clarification_reason": string | null, "recommended_next_dimension_id": string | null }`,
    userPrompt: JSON.stringify({
      dimensions: params.dimensions.map((d) => ({
        id: d.id,
        name: d.name,
        priority: d.priority,
        description: d.description,
      })),
      current_coverage: params.currentCoverage,
      existing_context: compactSessionContext(params.existingContext, 10),
      previous_assistant_was_clarification:
        params.previousAssistantWasClarification,
      turn_count: params.turnCount,
      latest_respondent_message: params.latestRespondentMessage,
    }),
    schema: contextUpdateSchema,
    temperature: 0.2,
    maxTokens: 900,
  });

  if (live) {
    return {
      ...live.data,
      context_additions: groundContextAdditions(
        live.data.context_additions,
        params.latestRespondentMessage,
        validDimIds
      ),
      coverage_updates: mergeDimensionCoverage(
        params.currentCoverage,
        live.data.coverage_updates,
        params.dimensions
      ),
      simulated: false,
      provider: live.provider,
      model: live.model,
    };
  }

  // Deterministic fallback when no live AI provider succeeds
  const msg = params.latestRespondentMessage.trim();
  const lower = msg.toLowerCase();
  const quote = msg.length > 180 ? `${msg.slice(0, 177)}...` : msg;
  const matchedDim =
    matchDimensionByKeywords(msg, params.dimensions) ??
    selectNextUncoveredDimension(params.dimensions, params.currentCoverage) ??
    params.dimensions[0];

  const updatedCoverage: Record<string, CoverageLevel> = {
    ...params.currentCoverage,
  };
  if (matchedDim) {
    const prev = updatedCoverage[matchedDim.id] ?? "not_explored";
    updatedCoverage[matchedDim.id] =
      prev === "not_explored"
        ? msg.length > 75
          ? "medium"
          : "low"
        : prev === "low"
        ? "medium"
        : "high";
  }

  const additions: ContextAddition[] = [
    {
      category: /\b(hard|difficult|struggle|problem|issue|frustrat|never|can't|cannot|stress|overwhelm|delay|procrastin)\b/.test(
        lower
      )
        ? "challenge"
        : "reported_experience",
      description:
        msg.length > 120
          ? `Respondent stated: ${msg.slice(0, 120)}...`
          : `Respondent stated: ${msg}`,
      evidence_quote: quote,
      provenance_type: params.previousAssistantWasClarification
        ? "clarified_detail"
        : "explicit_report",
      confidence: "high",
      dimension_id: matchedDim?.id ?? null,
    },
  ];

  const hasTension =
    /\b(but|however|although|yet|even though)\b/.test(lower) && msg.length > 35;
  if (hasTension) {
    additions.push({
      category: "contradiction",
      description:
        "Respondent expressed a contrast between intent/understanding and observed behaviour — clarify gently without assuming cause.",
      evidence_quote: quote,
      provenance_type: "contradiction",
      confidence: "exploratory",
      dimension_id: matchedDim?.id ?? null,
    });
  }

  const nextDim = selectNextUncoveredDimension(
    params.dimensions,
    updatedCoverage,
    matchedDim?.id
  );

  recordAiUsage({
    service: "ContextManagementService",
    task: "context_management",
    provider: "demo",
    model: "demo-context-manager",
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    latencyMs: 4,
    simulated: true,
    fallbackUsed: false,
    status: "ok",
    timestamp: new Date().toISOString(),
  });

  return {
    context_additions: additions,
    coverage_updates: mergeDimensionCoverage(
      params.currentCoverage,
      updatedCoverage,
      params.dimensions
    ),
    needs_clarification: msg.split(/\s+/).length < 7 || hasTension,
    clarification_reason: hasTension
      ? "Contrast detected between two parts of respondent statement."
      : msg.split(/\s+/).length < 7
      ? "Brief answer would benefit from a concrete example."
      : null,
    recommended_next_dimension_id: nextDim?.id ?? null,
    simulated: true,
    provider: "demo",
    model: "demo-context-manager",
  };
}

export const ContextManagementService = {
  updateSessionContext,
  compactSessionContext,
  mergeDimensionCoverage,
  groundContextAdditions,
  matchDimensionByKeywords,
  selectNextUncoveredDimension,
};
