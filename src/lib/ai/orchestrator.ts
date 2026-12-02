import { z } from "zod";
import {
  DEPRECATED_MODELS,
  estimateModelCostUsd,
  getAiSystemConfig,
  getModelForTier,
  resolveSupportedReasoning,
  type AiProviderId,
  type AiTask,
  type EscalationReason,
  type ModelTier,
  type ProviderEndpointConfig,
  type ReasoningEffort,
} from "./config";
import { geminiAdapter } from "./adapters/gemini";
import { openaiAdapter } from "./adapters/openai";
import {
  AiProviderError,
  type AiProviderAdapter,
} from "./adapters/types";

const ADAPTERS: Record<AiProviderId, AiProviderAdapter> = {
  gemini: geminiAdapter,
  openai: openaiAdapter,
};

const callTimestamps: number[] = [];
const MAX_CALLS_PER_MINUTE = 120;

function checkRateLimit(): void {
  const now = Date.now();
  while (callTimestamps.length > 0 && now - callTimestamps[0] > 60_000) {
    callTimestamps.shift();
  }
  if (callTimestamps.length >= MAX_CALLS_PER_MINUTE) {
    throw new Error("AI request rate limit exceeded. Please retry shortly.");
  }
  callTimestamps.push(now);
}

function createRequestId(): string {
  return `ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface AiUsageRecord {
  requestId?: string;
  service: string;
  task: AiTask | "connectivity_test" | "cross_validation";
  provider: AiProviderId | "demo";
  model: string;
  tier?: ModelTier;
  reasoningEffort?: ReasoningEffort;
  promptTokens: number;
  completionTokens: number;
  cachedTokens?: number;
  totalTokens: number;
  estimatedCostUsd?: number;
  latencyMs: number;
  simulated: boolean;
  fallbackUsed: boolean;
  fallbackReason?: string;
  escalated?: boolean;
  escalationReason?: EscalationReason;
  status: "ok" | "error";
  errorCode?: string;
  timestamp: string;
}

const recentUsageLog: AiUsageRecord[] = [];

export function recordAiUsage(entry: AiUsageRecord): void {
  const enriched: AiUsageRecord = {
    requestId: entry.requestId ?? createRequestId(),
    cachedTokens: entry.cachedTokens ?? 0,
    estimatedCostUsd:
      entry.estimatedCostUsd ??
      (entry.simulated
        ? 0
        : estimateModelCostUsd({
            model: entry.model,
            promptTokens: entry.promptTokens,
            completionTokens: entry.completionTokens,
            cachedTokens: entry.cachedTokens,
          })),
    ...entry,
  };
  recentUsageLog.unshift(enriched);
  if (recentUsageLog.length > 150) recentUsageLog.pop();
}

export function getRecentAiUsage(): AiUsageRecord[] {
  return [...recentUsageLog];
}

export function getAiUsageSummary(): {
  totalCalls: number;
  liveCalls: number;
  fallbackCalls: number;
  escalatedCalls: number;
  simulatedCalls: number;
  errorCalls: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalCachedTokens: number;
  totalTokens: number;
  totalEstimatedCostUsd: number;
  byProvider: Record<
    string,
    { calls: number; tokens: number; costUsd: number; avgLatencyMs: number }
  >;
  byModel: Record<
    string,
    { calls: number; tokens: number; costUsd: number; avgLatencyMs: number; errors: number }
  >;
} {
  let liveCalls = 0;
  let fallbackCalls = 0;
  let escalatedCalls = 0;
  let simulatedCalls = 0;
  let errorCalls = 0;
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let totalCachedTokens = 0;
  let totalTokens = 0;
  let totalEstimatedCostUsd = 0;

  const providerAccum: Record<
    string,
    { calls: number; tokens: number; costUsd: number; latencySum: number }
  > = {};
  const modelAccum: Record<
    string,
    { calls: number; tokens: number; costUsd: number; latencySum: number; errors: number }
  > = {};

  for (const r of recentUsageLog) {
    if (r.status === "error") errorCalls += 1;
    else if (r.simulated) simulatedCalls += 1;
    else liveCalls += 1;
    if (r.fallbackUsed) fallbackCalls += 1;
    if (r.escalated) escalatedCalls += 1;

    const cost = r.estimatedCostUsd ?? 0;
    totalPromptTokens += r.promptTokens;
    totalCompletionTokens += r.completionTokens;
    totalCachedTokens += r.cachedTokens ?? 0;
    totalTokens += r.totalTokens;
    totalEstimatedCostUsd += cost;

    const p = providerAccum[r.provider] ?? {
      calls: 0,
      tokens: 0,
      costUsd: 0,
      latencySum: 0,
    };
    p.calls += 1;
    p.tokens += r.totalTokens;
    p.costUsd += cost;
    p.latencySum += r.latencyMs;
    providerAccum[r.provider] = p;

    const m = modelAccum[r.model] ?? {
      calls: 0,
      tokens: 0,
      costUsd: 0,
      latencySum: 0,
      errors: 0,
    };
    m.calls += 1;
    m.tokens += r.totalTokens;
    m.costUsd += cost;
    m.latencySum += r.latencyMs;
    if (r.status === "error") m.errors += 1;
    modelAccum[r.model] = m;
  }

  const byProvider: Record<
    string,
    { calls: number; tokens: number; costUsd: number; avgLatencyMs: number }
  > = {};
  for (const [k, v] of Object.entries(providerAccum)) {
    byProvider[k] = {
      calls: v.calls,
      tokens: v.tokens,
      costUsd: Math.round(v.costUsd * 1_000_000) / 1_000_000,
      avgLatencyMs: v.calls > 0 ? Math.round(v.latencySum / v.calls) : 0,
    };
  }

  const byModel: Record<
    string,
    { calls: number; tokens: number; costUsd: number; avgLatencyMs: number; errors: number }
  > = {};
  for (const [k, v] of Object.entries(modelAccum)) {
    byModel[k] = {
      calls: v.calls,
      tokens: v.tokens,
      costUsd: Math.round(v.costUsd * 1_000_000) / 1_000_000,
      avgLatencyMs: v.calls > 0 ? Math.round(v.latencySum / v.calls) : 0,
      errors: v.errors,
    };
  }

  return {
    totalCalls: recentUsageLog.length,
    liveCalls,
    fallbackCalls,
    escalatedCalls,
    simulatedCalls,
    errorCalls,
    totalPromptTokens,
    totalCompletionTokens,
    totalCachedTokens,
    totalTokens,
    totalEstimatedCostUsd: Math.round(totalEstimatedCostUsd * 1_000_000) / 1_000_000,
    byProvider,
    byModel,
  };
}

export function extractJsonPayload(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    return trimmed;
  }
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    return fenceMatch[1].trim();
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export interface StructuredAiResult<T> {
  requestId: string;
  data: T;
  provider: AiProviderId;
  model: string;
  tier: ModelTier;
  reasoningEffort?: ReasoningEffort;
  fallbackUsed: boolean;
  fallbackReason?: string;
  escalated: boolean;
  escalationReason?: EscalationReason;
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
}

export interface StructuredAiParams<T> {
  service: string;
  task: AiTask;
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T>;
  temperature?: number;
  maxTokens?: number;
  /** Optional explicit provider override. */
  providerOverride?: AiProviderId;
  /** Optional explicit model override. */
  modelOverride?: string;
  /** Optional explicit tier override ("primary" | "advanced"). */
  tierOverride?: ModelTier;
  /** Optional explicit reasoning effort override. */
  reasoningEffort?: ReasoningEffort;
  /** Justified controlled escalation metadata (activates advanced tier). */
  escalation?: {
    reason: EscalationReason;
    detail?: string;
    reasoningEffort?: ReasoningEffort;
  };
  /** Automatically escalate once to advanced tier if primary fails JSON/schema validation. */
  allowSchemaEscalation?: boolean;
  disableFallback?: boolean;
  /** Optional custom adapter map for deterministic failure/fallback tests. */
  adaptersOverride?: Partial<Record<AiProviderId, AiProviderAdapter>>;
}

async function runSingleProviderStructured<T>(params: {
  requestId: string;
  service: string;
  task: AiTask;
  endpoint: ProviderEndpointConfig;
  adapter: AiProviderAdapter;
  tier: ModelTier;
  reasoningEffort?: ReasoningEffort;
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T>;
  temperature?: number;
  maxTokens?: number;
  timeoutMs: number;
  maxRetries: number;
  fallbackUsed: boolean;
  fallbackReason?: string;
  escalated: boolean;
  escalationReason?: EscalationReason;
  modelOverride?: string;
}): Promise<StructuredAiResult<T>> {
  const model = params.modelOverride || getModelForTier(params.endpoint, params.tier);

  if (DEPRECATED_MODELS.has(model.trim().toLowerCase())) {
    throw new AiProviderError({
      provider: params.endpoint.provider,
      code: "MODEL_UNAVAILABLE",
      message: `Model "${model}" is deprecated and blocked by CCR Forms policy.`,
      retryable: false,
    });
  }

  const effectiveReasoning = resolveSupportedReasoning(
    params.endpoint.provider,
    model,
    params.reasoningEffort
  );

  let lastError: unknown;

  for (let attempt = 1; attempt <= params.maxRetries; attempt++) {
    try {
      const response = await params.adapter.complete({
        systemPrompt: params.systemPrompt,
        userPrompt: params.userPrompt,
        model,
        baseUrl: params.endpoint.baseUrl,
        apiKey: params.endpoint.apiKey,
        temperature: params.temperature,
        maxTokens: params.maxTokens,
        timeoutMs: params.timeoutMs,
        jsonMode: true,
        reasoningEffort: effectiveReasoning,
      });

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(extractJsonPayload(response.content));
      } catch (parseErr) {
        throw new AiProviderError({
          provider: params.endpoint.provider,
          code: "INVALID_JSON",
          message: `Provider returned non-JSON output: ${
            parseErr instanceof Error ? parseErr.message : "parse error"
          }`,
          retryable: true,
        });
      }

      const validated = params.schema.safeParse(parsedJson);
      if (!validated.success) {
        const issue = validated.error.issues[0];
        throw new AiProviderError({
          provider: params.endpoint.provider,
          code: "SCHEMA_VALIDATION_ERROR",
          message: `Output failed schema validation at ${
            issue?.path?.join(".") || "root"
          }: ${issue?.message ?? "invalid structure"}`,
          retryable: true,
        });
      }

      const estimatedCostUsd = estimateModelCostUsd({
        model: response.model,
        promptTokens: response.promptTokens,
        completionTokens: response.completionTokens,
        cachedTokens: response.cachedTokens,
      });

      recordAiUsage({
        requestId: params.requestId,
        service: params.service,
        task: params.task,
        provider: response.provider,
        model: response.model,
        tier: params.tier,
        reasoningEffort: effectiveReasoning,
        promptTokens: response.promptTokens,
        completionTokens: response.completionTokens,
        cachedTokens: response.cachedTokens,
        totalTokens: response.totalTokens,
        estimatedCostUsd,
        latencyMs: response.latencyMs,
        simulated: false,
        fallbackUsed: params.fallbackUsed,
        fallbackReason: params.fallbackReason,
        escalated: params.escalated,
        escalationReason: params.escalationReason,
        status: "ok",
        timestamp: new Date().toISOString(),
      });

      return {
        requestId: params.requestId,
        data: validated.data,
        provider: response.provider,
        model: response.model,
        tier: params.tier,
        reasoningEffort: effectiveReasoning,
        fallbackUsed: params.fallbackUsed,
        fallbackReason: params.fallbackReason,
        escalated: params.escalated,
        escalationReason: params.escalationReason,
        promptTokens: response.promptTokens,
        completionTokens: response.completionTokens,
        cachedTokens: response.cachedTokens,
        totalTokens: response.totalTokens,
        estimatedCostUsd,
        latencyMs: response.latencyMs,
      };
    } catch (err) {
      lastError = err;
      const aiErr = err instanceof AiProviderError ? err : null;
      const retryable = aiErr ? aiErr.retryable : true;

      if (!retryable || attempt >= params.maxRetries) {
        recordAiUsage({
          requestId: params.requestId,
          service: params.service,
          task: params.task,
          provider: params.endpoint.provider,
          model,
          tier: params.tier,
          reasoningEffort: effectiveReasoning,
          promptTokens: 0,
          completionTokens: 0,
          cachedTokens: 0,
          totalTokens: 0,
          estimatedCostUsd: 0,
          latencyMs: 0,
          simulated: false,
          fallbackUsed: params.fallbackUsed,
          fallbackReason: params.fallbackReason,
          escalated: params.escalated,
          escalationReason: params.escalationReason,
          status: "error",
          errorCode: aiErr?.code ?? "UNKNOWN_ERROR",
          timestamp: new Date().toISOString(),
        });
        throw err;
      }

      const delayMs = 350 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 120);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("AI provider execution failed");
}

/**
 * Centralized, policy-governed structured AI orchestrator:
 * - Routes each task to its Official Model Catalogue provider & tier
 * - Applies controlled escalation only when justified (caller trigger or schema failure)
 * - Never silently rewrites model identifiers; logs failures and executes explicit fallback routes
 * - Returns null only if no configured provider succeeds so callers preserve raw respondent data.
 */
export async function executeStructuredAi<T>(
  params: StructuredAiParams<T>
): Promise<StructuredAiResult<T> | null> {
  const cfg = await getAiSystemConfig();
  const route = cfg.routing[params.task];
  const requestId = createRequestId();

  const primaryId: AiProviderId = params.providerOverride ?? route.primary;
  const fallbackId: AiProviderId = primaryId === "gemini" ? "openai" : "gemini";

  const callerEscalated = Boolean(params.escalation) && cfg.escalationEnabled;
  const baseTier: ModelTier = callerEscalated
    ? "advanced"
    : params.tierOverride ?? route.tier;
  const baseReasoning: ReasoningEffort =
    params.escalation?.reasoningEffort ??
    params.reasoningEffort ??
    (baseTier === "advanced" ? "high" : route.defaultReasoning);

  const primaryAvailable =
    cfg.providers[primaryId].configured || Boolean(params.adaptersOverride?.[primaryId]);
  const fallbackAvailable =
    !params.disableFallback &&
    cfg.fallbackEnabled &&
    (cfg.providers[fallbackId].configured || Boolean(params.adaptersOverride?.[fallbackId]));

  if (!primaryAvailable && !fallbackAvailable) {
    return null;
  }

  checkRateLimit();

  let fallbackReason: string | undefined;

  if (primaryAvailable) {
    const endpoint = cfg.providers[primaryId];
    const adapter = params.adaptersOverride?.[primaryId] ?? ADAPTERS[primaryId];

    try {
      return await runSingleProviderStructured({
        requestId,
        service: params.service,
        task: params.task,
        endpoint,
        adapter,
        tier: baseTier,
        reasoningEffort: baseReasoning,
        systemPrompt: params.systemPrompt,
        userPrompt: params.userPrompt,
        schema: params.schema,
        temperature: params.temperature,
        maxTokens: params.maxTokens,
        timeoutMs: cfg.timeoutMs,
        maxRetries: cfg.maxRetries,
        fallbackUsed: false,
        escalated: callerEscalated,
        escalationReason: params.escalation?.reason,
        modelOverride: params.modelOverride,
      });
    } catch (err) {
      const aiErr = err instanceof AiProviderError ? err : null;
      const errMsg = err instanceof Error ? err.message : "unknown error";
      console.warn(
        `[AI:${requestId}:${params.service}:${params.task}] Primary "${primaryId}" (${getModelForTier(
          endpoint,
          baseTier
        )}) failed:`,
        errMsg
      );

      // Controlled escalation: if primary tier failed structured output validation after retries,
      // escalate once to the same provider's advanced tier before falling back cross-provider.
      const shouldEscalateOnSchema =
        cfg.escalationEnabled &&
        params.allowSchemaEscalation !== false &&
        baseTier === "primary" &&
        !params.modelOverride &&
        (aiErr?.code === "SCHEMA_VALIDATION_ERROR" || aiErr?.code === "INVALID_JSON") &&
        endpoint.advancedModel !== endpoint.model;

      if (shouldEscalateOnSchema) {
        try {
          console.info(
            `[AI:${requestId}:${params.service}:${params.task}] Escalating to ${primaryId}/${endpoint.advancedModel} due to schema_validation_failure.`
          );
          return await runSingleProviderStructured({
            requestId,
            service: params.service,
            task: params.task,
            endpoint,
            adapter,
            tier: "advanced",
            reasoningEffort: "high",
            systemPrompt: params.systemPrompt,
            userPrompt: params.userPrompt,
            schema: params.schema,
            temperature: Math.min(params.temperature ?? 0.25, 0.2),
            maxTokens: params.maxTokens,
            timeoutMs: cfg.timeoutMs,
            maxRetries: 1,
            fallbackUsed: false,
            escalated: true,
            escalationReason: "schema_validation_failure",
          });
        } catch (escErr) {
          fallbackReason = `Primary (${aiErr?.code ?? "ERROR"}) & escalated model failed`;
          console.warn(
            `[AI:${requestId}:${params.service}:${params.task}] Escalated "${primaryId}" (${endpoint.advancedModel}) failed:`,
            escErr instanceof Error ? escErr.message : "unknown error"
          );
        }
      } else {
        fallbackReason = `${primaryId}/${getModelForTier(endpoint, baseTier)} unavailable (${
          aiErr?.code ?? "ERROR"
        })`;
      }
    }
  } else {
    fallbackReason = `${primaryId.toUpperCase()}_API_KEY not configured`;
  }

  // Explicit tier-matched cross-provider fallback route:
  // primary tier: gemini-4-neon <-> gpt-6.2-sol
  // advanced tier: gemini-4-carbon <-> gpt-6.2-astra
  if (fallbackAvailable) {
    const fbEndpoint = cfg.providers[fallbackId];
    const fbAdapter = params.adaptersOverride?.[fallbackId] ?? ADAPTERS[fallbackId];
    try {
      return await runSingleProviderStructured({
        requestId,
        service: params.service,
        task: params.task,
        endpoint: fbEndpoint,
        adapter: fbAdapter,
        tier: baseTier,
        reasoningEffort: baseTier === "advanced" ? "high" : "medium",
        systemPrompt: params.systemPrompt,
        userPrompt: params.userPrompt,
        schema: params.schema,
        temperature: params.temperature,
        maxTokens: params.maxTokens,
        timeoutMs: cfg.timeoutMs,
        maxRetries: cfg.maxRetries,
        fallbackUsed: true,
        fallbackReason,
        escalated: callerEscalated,
        escalationReason: params.escalation?.reason,
      });
    } catch (fbErr) {
      console.warn(
        `[AI:${requestId}:${params.service}:${params.task}] Fallback "${fallbackId}" (${getModelForTier(
          fbEndpoint,
          baseTier
        )}) failed:`,
        fbErr instanceof Error ? fbErr.message : "unknown error"
      );
    }
  }

  return null;
}

const crossValidationReviewSchema = z.object({
  agreement_level: z.enum(["high", "moderate", "divergent"]),
  confirmed_points: z.array(z.string()).default([]),
  cautions_or_gaps: z.array(z.string()).default([]),
  additional_hypothesis: z.string().nullable().default(null),
});

export type CrossValidationReview = z.infer<typeof crossValidationReviewSchema> & {
  reviewerProvider: AiProviderId;
  reviewerModel: string;
};

export async function crossValidateAnalysis(params: {
  service: string;
  primaryProvider: AiProviderId;
  evidenceContext: unknown;
  primaryOutput: unknown;
  force?: boolean;
}): Promise<CrossValidationReview | null> {
  const cfg = await getAiSystemConfig();
  const shouldRun = params.force || cfg.crossValidationEnabled;
  if (!shouldRun) return null;

  const reviewerId: AiProviderId =
    params.primaryProvider === "openai" ? "gemini" : "openai";
  if (!cfg.providers[reviewerId].configured) return null;

  const res = await executeStructuredAi({
    service: `${params.service}:CrossValidator`,
    task: reviewerId === "gemini" ? "complex_contextual_analysis" : "cross_respondent_analysis",
    providerOverride: reviewerId,
    disableFallback: true,
    systemPrompt: `You are an independent research methodology auditor in CCR Forms.
Review the primary AI analysis strictly against the provided respondent evidence.
Flag any overclaiming, confusion between explicit respondent facts and AI interpretations, or missed minority signals.
Never invent quotes or numbers.
Return ONLY JSON: { "agreement_level": "high"|"moderate"|"divergent", "confirmed_points": string[], "cautions_or_gaps": string[], "additional_hypothesis": string | null }`,
    userPrompt: JSON.stringify({
      evidence_context: params.evidenceContext,
      primary_analysis: params.primaryOutput,
    }),
    schema: crossValidationReviewSchema,
    temperature: 0.2,
    maxTokens: 900,
  });

  if (!res) return null;
  return {
    ...res.data,
    reviewerProvider: res.provider,
    reviewerModel: res.model,
  };
}

const pingSchema = z.object({
  status: z.string().min(1),
  provider_echo: z.string().optional(),
});

export async function testProviderConnectivity(
  provider: AiProviderId
): Promise<{
  provider: AiProviderId;
  configured: boolean;
  ok: boolean;
  model: string;
  advancedModel: string;
  latencyMs: number;
  tokens: number;
  error?: string;
}> {
  const cfg = await getAiSystemConfig();
  const endpoint = cfg.providers[provider];
  if (!endpoint.configured) {
    return {
      provider,
      configured: false,
      ok: false,
      model: endpoint.model,
      advancedModel: endpoint.advancedModel,
      latencyMs: 0,
      tokens: 0,
      error: `${provider.toUpperCase()}_API_KEY is not configured.`,
    };
  }

  const started = Date.now();
  try {
    const res = await ADAPTERS[provider].complete({
      systemPrompt:
        'Return strictly valid JSON: {"status":"ok","provider_echo":"ready"}',
      userPrompt: "Respond with the connectivity JSON payload.",
      model: endpoint.model,
      baseUrl: endpoint.baseUrl,
      apiKey: endpoint.apiKey,
      temperature: 0,
      maxTokens: 64,
      timeoutMs: Math.min(cfg.timeoutMs, 15000),
      jsonMode: true,
    });

    const parsed = pingSchema.safeParse(JSON.parse(extractJsonPayload(res.content)));
    if (!parsed.success) {
      throw new Error("Provider responded, but JSON schema check failed.");
    }

    recordAiUsage({
      service: "ConnectivityCheck",
      task: "connectivity_test",
      provider: res.provider,
      model: res.model,
      tier: "primary",
      promptTokens: res.promptTokens,
      completionTokens: res.completionTokens,
      cachedTokens: res.cachedTokens,
      totalTokens: res.totalTokens,
      latencyMs: res.latencyMs,
      simulated: false,
      fallbackUsed: false,
      status: "ok",
      timestamp: new Date().toISOString(),
    });

    return {
      provider,
      configured: true,
      ok: true,
      model: res.model,
      advancedModel: endpoint.advancedModel,
      latencyMs: res.latencyMs,
      tokens: res.totalTokens,
    };
  } catch (err) {
    const latencyMs = Date.now() - started;
    recordAiUsage({
      service: "ConnectivityCheck",
      task: "connectivity_test",
      provider,
      model: endpoint.model,
      tier: "primary",
      promptTokens: 0,
      completionTokens: 0,
      cachedTokens: 0,
      totalTokens: 0,
      latencyMs,
      simulated: false,
      fallbackUsed: false,
      status: "error",
      errorCode: err instanceof AiProviderError ? err.code : "ERROR",
      timestamp: new Date().toISOString(),
    });
    return {
      provider,
      configured: true,
      ok: false,
      model: endpoint.model,
      advancedModel: endpoint.advancedModel,
      latencyMs,
      tokens: 0,
      error: err instanceof Error ? err.message : "Connectivity check failed",
    };
  }
}
