import { z } from "zod";
import {
  getAiSystemConfig,
  type AiProviderId,
  type AiTask,
  type ProviderEndpointConfig,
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

export interface AiUsageRecord {
  service: string;
  task: AiTask | "connectivity_test" | "cross_validation";
  provider: AiProviderId | "demo";
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number;
  simulated: boolean;
  fallbackUsed: boolean;
  status: "ok" | "error";
  errorCode?: string;
  timestamp: string;
}

const recentUsageLog: AiUsageRecord[] = [];

export function recordAiUsage(entry: AiUsageRecord): void {
  recentUsageLog.unshift(entry);
  if (recentUsageLog.length > 100) recentUsageLog.pop();
}

export function getRecentAiUsage(): AiUsageRecord[] {
  return [...recentUsageLog];
}

export function getAiUsageSummary(): {
  totalCalls: number;
  liveCalls: number;
  fallbackCalls: number;
  simulatedCalls: number;
  errorCalls: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  byProvider: Record<
    string,
    { calls: number; tokens: number; avgLatencyMs: number }
  >;
} {
  let liveCalls = 0;
  let fallbackCalls = 0;
  let simulatedCalls = 0;
  let errorCalls = 0;
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let totalTokens = 0;

  const providerAccum: Record<
    string,
    { calls: number; tokens: number; latencySum: number }
  > = {};

  for (const r of recentUsageLog) {
    if (r.status === "error") errorCalls += 1;
    else if (r.simulated) simulatedCalls += 1;
    else liveCalls += 1;
    if (r.fallbackUsed) fallbackCalls += 1;

    totalPromptTokens += r.promptTokens;
    totalCompletionTokens += r.completionTokens;
    totalTokens += r.totalTokens;

    const p = providerAccum[r.provider] ?? {
      calls: 0,
      tokens: 0,
      latencySum: 0,
    };
    p.calls += 1;
    p.tokens += r.totalTokens;
    p.latencySum += r.latencyMs;
    providerAccum[r.provider] = p;
  }

  const byProvider: Record<
    string,
    { calls: number; tokens: number; avgLatencyMs: number }
  > = {};
  for (const [k, v] of Object.entries(providerAccum)) {
    byProvider[k] = {
      calls: v.calls,
      tokens: v.tokens,
      avgLatencyMs: v.calls > 0 ? Math.round(v.latencySum / v.calls) : 0,
    };
  }

  return {
    totalCalls: recentUsageLog.length,
    liveCalls,
    fallbackCalls,
    simulatedCalls,
    errorCalls,
    totalPromptTokens,
    totalCompletionTokens,
    totalTokens,
    byProvider,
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
  data: T;
  provider: AiProviderId;
  model: string;
  fallbackUsed: boolean;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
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
  /** Optional explicit provider override (bypasses task default while still honoring fallback unless disableFallback=true). */
  providerOverride?: AiProviderId;
  /** Optional explicit model override. */
  modelOverride?: string;
  disableFallback?: boolean;
  /** Optional custom adapter map for deterministic failure/fallback tests. */
  adaptersOverride?: Partial<Record<AiProviderId, AiProviderAdapter>>;
}

async function runSingleProviderStructured<T>(params: {
  service: string;
  task: AiTask;
  endpoint: ProviderEndpointConfig;
  adapter: AiProviderAdapter;
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T>;
  temperature?: number;
  maxTokens?: number;
  timeoutMs: number;
  maxRetries: number;
  fallbackUsed: boolean;
  modelOverride?: string;
}): Promise<StructuredAiResult<T>> {
  const model = params.modelOverride || params.endpoint.model;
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

      recordAiUsage({
        service: params.service,
        task: params.task,
        provider: response.provider,
        model: response.model,
        promptTokens: response.promptTokens,
        completionTokens: response.completionTokens,
        totalTokens: response.totalTokens,
        latencyMs: response.latencyMs,
        simulated: false,
        fallbackUsed: params.fallbackUsed,
        status: "ok",
        timestamp: new Date().toISOString(),
      });

      return {
        data: validated.data,
        provider: response.provider,
        model: response.model,
        fallbackUsed: params.fallbackUsed,
        promptTokens: response.promptTokens,
        completionTokens: response.completionTokens,
        totalTokens: response.totalTokens,
        latencyMs: response.latencyMs,
      };
    } catch (err) {
      lastError = err;
      const aiErr = err instanceof AiProviderError ? err : null;
      const retryable = aiErr ? aiErr.retryable : true;

      if (!retryable || attempt >= params.maxRetries) {
        recordAiUsage({
          service: params.service,
          task: params.task,
          provider: params.endpoint.provider,
          model,
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          latencyMs: 0,
          simulated: false,
          fallbackUsed: params.fallbackUsed,
          status: "error",
          errorCode: aiErr?.code ?? "UNKNOWN_ERROR",
          timestamp: new Date().toISOString(),
        });
        throw err;
      }

      // Exponential backoff with light jitter before retrying
      const delayMs = 350 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 120);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("AI provider execution failed");
}

/**
 * Centralized, task-routed structured AI orchestrator.
 * - Routes each task to its configured primary provider (Gemini or OpenAI)
 * - Validates machine-readable outputs against a strict Zod schema
 * - Retries transient failures and automatically falls back to the secondary provider if enabled
 * - Returns null only if no configured provider succeeds, allowing callers to degrade gracefully
 *   without ever losing respondent data.
 */
export async function executeStructuredAi<T>(
  params: StructuredAiParams<T>
): Promise<StructuredAiResult<T> | null> {
  const cfg = await getAiSystemConfig();
  const route = cfg.routing[params.task];
  const primaryId: AiProviderId = params.providerOverride ?? route.primary;
  const fallbackId: AiProviderId =
    primaryId === "gemini" ? "openai" : "gemini";

  const candidateOrder: Array<{
    id: AiProviderId;
    isFallback: boolean;
  }> = [];

  if (cfg.providers[primaryId].configured || params.adaptersOverride?.[primaryId]) {
    candidateOrder.push({ id: primaryId, isFallback: false });
  }

  const allowFallback = !params.disableFallback && cfg.fallbackEnabled;
  if (
    allowFallback &&
    (cfg.providers[fallbackId].configured || params.adaptersOverride?.[fallbackId])
  ) {
    candidateOrder.push({
      id: fallbackId,
      isFallback: true,
    });
  }

  if (candidateOrder.length === 0) {
    return null;
  }

  checkRateLimit();

  for (const candidate of candidateOrder) {
    const endpoint = cfg.providers[candidate.id];
    const adapter = params.adaptersOverride?.[candidate.id] ?? ADAPTERS[candidate.id];
    try {
      return await runSingleProviderStructured({
        service: params.service,
        task: params.task,
        endpoint,
        adapter,
        systemPrompt: params.systemPrompt,
        userPrompt: params.userPrompt,
        schema: params.schema,
        temperature: params.temperature,
        maxTokens: params.maxTokens,
        timeoutMs: cfg.timeoutMs,
        maxRetries: cfg.maxRetries,
        fallbackUsed: candidate.isFallback,
        modelOverride: candidate.isFallback ? undefined : params.modelOverride,
      });
    } catch (err) {
      console.warn(
        `[AI:${params.service}:${params.task}] Provider "${candidate.id}" failed${
          candidate.isFallback ? " (fallback)" : ""
        }:`,
        err instanceof Error ? err.message : "unknown error"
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

/**
 * Optional independent cross-validation: invokes the secondary provider ONLY when
 * explicitly enabled and both providers are configured, to review an analytical
 * output independently for overclaiming, unsupported inferences, or missed signals.
 */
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
    task: "insight_generation",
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

/**
 * Live server-side connectivity check for a specific AI provider (used in diagnostics/testing).
 * Never returns API keys or secret values.
 */
export async function testProviderConnectivity(
  provider: AiProviderId
): Promise<{
  provider: AiProviderId;
  configured: boolean;
  ok: boolean;
  model: string;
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
      promptTokens: res.promptTokens,
      completionTokens: res.completionTokens,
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
      promptTokens: 0,
      completionTokens: 0,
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
      latencyMs,
      tokens: 0,
      error: err instanceof Error ? err.message : "Connectivity check failed",
    };
  }
}
