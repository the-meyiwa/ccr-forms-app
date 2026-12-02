import { getEnvVar, type CloudflareWorkerEnv } from "@/lib/cloudflare-env";

export type AiProviderId = "gemini" | "openai";
export type ModelTier = "primary" | "advanced";
export type ReasoningEffort = "medium" | "high" | "pro";

export type AiTask =
  | "interview"
  | "question_generation"
  | "clarification"
  | "context_management"
  | "response_extraction"
  | "theme_analysis"
  | "insight_generation"
  | "research_assistant"
  | "complex_contextual_analysis"
  | "cross_respondent_analysis"
  | "report_generation";

export type EscalationReason =
  | "conflicting_evidence"
  | "schema_validation_failure"
  | "multi_dimension_complexity"
  | "significant_contradictions"
  | "deep_reasoning_required"
  | "low_confidence_consequential";

export interface ProviderEndpointConfig {
  provider: AiProviderId;
  configured: boolean;
  apiKey: string;
  /** Primary tier model (Gemini 4 Neon / GPT-6.2 Sol) */
  model: string;
  /** Advanced analytical tier model (Gemini 4 Carbon / GPT-6.2 Astra) */
  advancedModel: string;
  baseUrl: string;
}

export interface TaskRouteConfig {
  primary: AiProviderId;
  fallback: AiProviderId;
  tier: ModelTier;
  defaultReasoning: ReasoningEffort;
  primaryModel: string;
  fallbackModel: string;
}

export interface AiSystemConfig {
  providers: Record<AiProviderId, ProviderEndpointConfig>;
  routing: Record<AiTask, TaskRouteConfig>;
  fallbackEnabled: boolean;
  escalationEnabled: boolean;
  crossValidationEnabled: boolean;
  timeoutMs: number;
  maxRetries: number;
}

export interface AiConfigurationStatus {
  valid: boolean;
  mode: "dual_live" | "single_live" | "demo_fallback";
  anyConfigured: boolean;
  catalogue: typeof OFFICIAL_MODEL_CATALOGUE;
  providers: Record<
    AiProviderId,
    {
      configured: boolean;
      model: string;
      advancedModel: string;
      baseUrl: string;
    }
  >;
  routing: Record<AiTask, TaskRouteConfig>;
  fallbackEnabled: boolean;
  escalationEnabled: boolean;
  crossValidationEnabled: boolean;
  timeoutMs: number;
  maxRetries: number;
  errors: string[];
  warnings: string[];
}

/**
 * CCR Forms Official Approved Model Catalogue.
 * Centralized here — never hardcode model identifiers in UI or service files.
 * Configurable via environment variables for controlled future replacements.
 */
export const OFFICIAL_MODEL_CATALOGUE = {
  gemini: {
    primary: "gemini-4-neon",
    advanced: "gemini-4-carbon",
  },
  openai: {
    primary: "gpt-6.2-sol",
    advanced: "gpt-6.2-astra",
  },
} as const;

export const DEPRECATED_MODELS = new Set<string>(["gemini-4-argon"]);

export const DEFAULT_GEMINI_MODEL = OFFICIAL_MODEL_CATALOGUE.gemini.primary;
export const DEFAULT_GEMINI_ADVANCED_MODEL = OFFICIAL_MODEL_CATALOGUE.gemini.advanced;
export const DEFAULT_GEMINI_BASE_URL =
  "https://generativelanguage.googleapis.com/v1beta";

export const DEFAULT_OPENAI_MODEL = OFFICIAL_MODEL_CATALOGUE.openai.primary;
export const DEFAULT_OPENAI_ADVANCED_MODEL = OFFICIAL_MODEL_CATALOGUE.openai.advanced;
export const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";

/**
 * Official Default Task Routing Policy:
 * - Conversational interviewing / question generation / clarification -> Gemini 4 Neon (fallback: GPT-6.2 Sol)
 * - Context extraction / structured extraction / theme analysis / synthesis / assistant -> GPT-6.2 Sol (fallback: Gemini 4 Neon)
 * - Complex contextual analysis -> Gemini 4 Carbon (fallback: GPT-6.2 Astra)
 * - Complex cross-respondent analysis -> GPT-6.2 Astra (fallback: Gemini 4 Carbon)
 * - Report generation -> GPT-6.2 Sol (escalates to GPT-6.2 Astra when justified)
 */
export const DEFAULT_TASK_POLICY: Record<
  AiTask,
  {
    primary: AiProviderId;
    tier: ModelTier;
    defaultReasoning: ReasoningEffort;
  }
> = {
  interview: { primary: "gemini", tier: "primary", defaultReasoning: "medium" },
  question_generation: { primary: "gemini", tier: "primary", defaultReasoning: "medium" },
  clarification: { primary: "gemini", tier: "primary", defaultReasoning: "high" },
  context_management: { primary: "openai", tier: "primary", defaultReasoning: "medium" },
  response_extraction: { primary: "openai", tier: "primary", defaultReasoning: "medium" },
  theme_analysis: { primary: "openai", tier: "primary", defaultReasoning: "medium" },
  insight_generation: { primary: "openai", tier: "primary", defaultReasoning: "medium" },
  research_assistant: { primary: "openai", tier: "primary", defaultReasoning: "medium" },
  complex_contextual_analysis: { primary: "gemini", tier: "advanced", defaultReasoning: "high" },
  cross_respondent_analysis: { primary: "openai", tier: "advanced", defaultReasoning: "high" },
  report_generation: { primary: "openai", tier: "primary", defaultReasoning: "medium" },
};

export const DEFAULT_TASK_ROUTING: Record<AiTask, AiProviderId> = Object.fromEntries(
  (Object.keys(DEFAULT_TASK_POLICY) as AiTask[]).map((k) => [
    k,
    DEFAULT_TASK_POLICY[k].primary,
  ])
) as Record<AiTask, AiProviderId>;

const TASK_ENV_KEYS: Record<AiTask, keyof CloudflareWorkerEnv> = {
  interview: "AI_PROVIDER_INTERVIEW",
  question_generation: "AI_PROVIDER_QUESTION_GEN",
  clarification: "AI_PROVIDER_CLARIFICATION",
  context_management: "AI_PROVIDER_CONTEXT",
  response_extraction: "AI_PROVIDER_EXTRACTION",
  theme_analysis: "AI_PROVIDER_THEME_ANALYSIS",
  insight_generation: "AI_PROVIDER_INSIGHT_GEN",
  research_assistant: "AI_PROVIDER_ASSISTANT",
  complex_contextual_analysis: "AI_PROVIDER_COMPLEX_CONTEXT",
  cross_respondent_analysis: "AI_PROVIDER_CROSS_RESPONDENT",
  report_generation: "AI_PROVIDER_REPORT_GEN",
};

/**
 * Per-1M-token USD cost reference table for cost telemetry (approximate reference rates).
 */
const MODEL_COST_PER_1M: Record<string, { input: number; output: number; cachedInput: number }> = {
  "gemini-4-neon": { input: 0.35, output: 1.4, cachedInput: 0.09 },
  "gemini-4-carbon": { input: 2.5, output: 10.0, cachedInput: 0.625 },
  "gpt-6.2-sol": { input: 0.5, output: 2.0, cachedInput: 0.125 },
  "gpt-6.2-astra": { input: 3.0, output: 12.0, cachedInput: 0.75 },
  "gemini-3.5-flash-lite": { input: 0.1, output: 0.4, cachedInput: 0.025 },
  "gpt-4o-mini": { input: 0.15, output: 0.6, cachedInput: 0.075 },
};

export function estimateModelCostUsd(params: {
  model: string;
  promptTokens: number;
  completionTokens: number;
  cachedTokens?: number;
}): number {
  const rates = MODEL_COST_PER_1M[params.model.toLowerCase()] ?? {
    input: 0.5,
    output: 2.0,
    cachedInput: 0.125,
  };
  const cached = Math.min(params.promptTokens, Math.max(0, params.cachedTokens ?? 0));
  const uncachedPrompt = Math.max(0, params.promptTokens - cached);
  const usd =
    (uncachedPrompt * rates.input +
      cached * rates.cachedInput +
      params.completionTokens * rates.output) /
    1_000_000;
  return Math.round(usd * 1_000_000) / 1_000_000;
}

/**
 * Determines whether a model accepts reasoning effort parameters.
 * Prevents applying unsupported reasoning settings to models that reject them.
 */
export function resolveSupportedReasoning(
  provider: AiProviderId,
  model: string,
  requested?: ReasoningEffort
): ReasoningEffort | undefined {
  if (!requested) return undefined;
  const m = model.toLowerCase();

  if (provider === "gemini") {
    if (m.includes("gemini-4-neon") || m.includes("gemini-4-carbon")) {
      return requested === "pro" ? "high" : requested;
    }
    return undefined;
  }

  // OpenAI
  if (m.includes("gpt-6.2-astra")) {
    return requested; // supports medium, high, pro
  }
  if (m.includes("gpt-6.2-sol") || /^o[134]/.test(m) || m.startsWith("gpt-5")) {
    return requested === "pro" ? "high" : requested;
  }
  return undefined;
}

export function getModelForTier(
  endpoint: ProviderEndpointConfig,
  tier: ModelTier
): string {
  return tier === "advanced" ? endpoint.advancedModel : endpoint.model;
}

function parseProvider(
  raw: string | undefined,
  defaultProvider: AiProviderId
): AiProviderId {
  if (!raw) return defaultProvider;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "gemini" || normalized === "google") return "gemini";
  if (normalized === "openai") return "openai";
  return defaultProvider;
}

function otherProvider(p: AiProviderId): AiProviderId {
  return p === "gemini" ? "openai" : "gemini";
}

function parseBool(raw: string | undefined, defaultValue: boolean): boolean {
  if (!raw) return defaultValue;
  const normalized = raw.trim().toLowerCase();
  if (["false", "0", "no", "off"].includes(normalized)) return false;
  if (["true", "1", "yes", "on"].includes(normalized)) return true;
  return defaultValue;
}

function parseClampedInt(
  raw: string | undefined,
  defaultValue: number,
  min: number,
  max: number
): number {
  if (!raw) return defaultValue;
  const n = Number(raw);
  if (!Number.isFinite(n)) return defaultValue;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export async function getAiSystemConfig(): Promise<AiSystemConfig> {
  const [
    geminiKey,
    geminiPrimaryModel,
    geminiLegacyModel,
    geminiAdvancedModel,
    geminiBaseUrl,
    openaiKey,
    legacyAiKey,
    openaiPrimaryModel,
    openaiLegacyModel,
    openaiAdvancedModel,
    legacyAiModel,
    openaiBaseUrl,
    legacyAiBaseUrl,
    fallbackRaw,
    escalationRaw,
    crossValidateRaw,
    timeoutRaw,
    retriesRaw,
  ] = await Promise.all([
    getEnvVar("GEMINI_API_KEY"),
    getEnvVar("GEMINI_PRIMARY_MODEL"),
    getEnvVar("GEMINI_MODEL"),
    getEnvVar("GEMINI_ADVANCED_MODEL"),
    getEnvVar("GEMINI_BASE_URL"),
    getEnvVar("OPENAI_API_KEY"),
    getEnvVar("AI_API_KEY"),
    getEnvVar("OPENAI_PRIMARY_MODEL"),
    getEnvVar("OPENAI_MODEL"),
    getEnvVar("OPENAI_ADVANCED_MODEL"),
    getEnvVar("AI_MODEL"),
    getEnvVar("OPENAI_BASE_URL"),
    getEnvVar("AI_BASE_URL"),
    getEnvVar("AI_FALLBACK_ENABLED"),
    getEnvVar("AI_ESCALATION_ENABLED"),
    getEnvVar("AI_CROSS_VALIDATE_ENABLED"),
    getEnvVar("AI_TIMEOUT_MS"),
    getEnvVar("AI_MAX_RETRIES"),
  ]);

  const resolvedGeminiKey = geminiKey ?? "";
  const resolvedOpenAiKey = openaiKey || legacyAiKey || "";

  const providers: Record<AiProviderId, ProviderEndpointConfig> = {
    gemini: {
      provider: "gemini",
      configured: resolvedGeminiKey.length > 0,
      apiKey: resolvedGeminiKey,
      model: geminiPrimaryModel || geminiLegacyModel || DEFAULT_GEMINI_MODEL,
      advancedModel: geminiAdvancedModel || DEFAULT_GEMINI_ADVANCED_MODEL,
      baseUrl: (geminiBaseUrl || DEFAULT_GEMINI_BASE_URL).replace(/\/+$/, ""),
    },
    openai: {
      provider: "openai",
      configured: resolvedOpenAiKey.length > 0,
      apiKey: resolvedOpenAiKey,
      model:
        openaiPrimaryModel ||
        openaiLegacyModel ||
        legacyAiModel ||
        DEFAULT_OPENAI_MODEL,
      advancedModel: openaiAdvancedModel || DEFAULT_OPENAI_ADVANCED_MODEL,
      baseUrl: (
        openaiBaseUrl ||
        legacyAiBaseUrl ||
        DEFAULT_OPENAI_BASE_URL
      ).replace(/\/+$/, ""),
    },
  };

  const routingEntries = await Promise.all(
    (Object.keys(DEFAULT_TASK_POLICY) as AiTask[]).map(async (task) => {
      const policy = DEFAULT_TASK_POLICY[task];
      const envVal = await getEnvVar(TASK_ENV_KEYS[task]);
      const primary = parseProvider(envVal, policy.primary);
      const fallback = otherProvider(primary);
      return [
        task,
        {
          primary,
          fallback,
          tier: policy.tier,
          defaultReasoning: policy.defaultReasoning,
          primaryModel: getModelForTier(providers[primary], policy.tier),
          fallbackModel: getModelForTier(providers[fallback], policy.tier),
        } satisfies TaskRouteConfig,
      ] as const;
    })
  );

  const routing = Object.fromEntries(routingEntries) as Record<
    AiTask,
    TaskRouteConfig
  >;

  return {
    providers,
    routing,
    fallbackEnabled: parseBool(fallbackRaw, true),
    escalationEnabled: parseBool(escalationRaw, true),
    crossValidationEnabled: parseBool(crossValidateRaw, false),
    timeoutMs: parseClampedInt(timeoutRaw, 45000, 3000, 120000),
    maxRetries: parseClampedInt(retriesRaw, 2, 1, 4),
  };
}

/**
 * Validates server-side AI configuration and produces actionable diagnostics
 * without ever exposing API keys or secret fragments.
 */
export async function validateAiConfiguration(): Promise<AiConfigurationStatus> {
  const cfg = await getAiSystemConfig();
  const errors: string[] = [];
  const warnings: string[] = [];

  const geminiReady = cfg.providers.gemini.configured;
  const openaiReady = cfg.providers.openai.configured;

  for (const provider of ["gemini", "openai"] as const) {
    const endpoint = cfg.providers[provider];
    try {
      const parsed = new URL(endpoint.baseUrl);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        errors.push(
          `${provider.toUpperCase()}_BASE_URL must use http:// or https://.`
        );
      }
    } catch {
      errors.push(`${provider.toUpperCase()}_BASE_URL is not a valid URL.`);
    }

    for (const [label, m] of [
      ["PRIMARY_MODEL", endpoint.model],
      ["ADVANCED_MODEL", endpoint.advancedModel],
    ] as const) {
      if (!m || m.trim().length < 2) {
        errors.push(`${provider.toUpperCase()}_${label} must be a non-empty model identifier.`);
      } else if (DEPRECATED_MODELS.has(m.trim().toLowerCase())) {
        errors.push(
          `Deprecated model "${m}" is prohibited by CCR Forms policy. Use approved catalogue models (${OFFICIAL_MODEL_CATALOGUE.gemini.primary}, ${OFFICIAL_MODEL_CATALOGUE.gemini.advanced}, ${OFFICIAL_MODEL_CATALOGUE.openai.primary}, ${OFFICIAL_MODEL_CATALOGUE.openai.advanced}).`
        );
      }
    }
  }

  // Verify secrets are never accidentally placed in NEXT_PUBLIC_* env vars
  const leakedPublicKeys = Object.keys(process.env).filter(
    (k) =>
      k.startsWith("NEXT_PUBLIC_") &&
      /(GEMINI|OPENAI|AI_API|SECRET|SERVICE_ROLE)/i.test(k) &&
      Boolean(process.env[k])
  );
  if (leakedPublicKeys.length > 0) {
    errors.push(
      `Security violation: sensitive environment variable(s) exposed with NEXT_PUBLIC_ prefix: ${leakedPublicKeys.join(", ")}. Remove NEXT_PUBLIC_ prefix immediately.`
    );
  }

  if (!geminiReady && !openaiReady) {
    warnings.push(
      "Neither GEMINI_API_KEY nor OPENAI_API_KEY is configured. Original submissions remain preserved; AI analysis marks pending or uses safe local fallback until provider secrets are configured."
    );
  } else if (!geminiReady) {
    warnings.push(
      cfg.fallbackEnabled
        ? `GEMINI_API_KEY is not configured. Conversational tasks will automatically fall back to OpenAI (${cfg.providers.openai.model}).`
        : "GEMINI_API_KEY is not configured and AI_FALLBACK_ENABLED=false."
    );
  } else if (!openaiReady) {
    warnings.push(
      cfg.fallbackEnabled
        ? `OPENAI_API_KEY is not configured. Analytical tasks will automatically fall back to Gemini (${cfg.providers.gemini.model}).`
        : "OPENAI_API_KEY is not configured and AI_FALLBACK_ENABLED=false."
    );
  }

  const mode: AiConfigurationStatus["mode"] =
    geminiReady && openaiReady
      ? "dual_live"
      : geminiReady || openaiReady
      ? "single_live"
      : "demo_fallback";

  return {
    valid: errors.length === 0,
    mode,
    anyConfigured: geminiReady || openaiReady,
    catalogue: OFFICIAL_MODEL_CATALOGUE,
    providers: {
      gemini: {
        configured: geminiReady,
        model: cfg.providers.gemini.model,
        advancedModel: cfg.providers.gemini.advancedModel,
        baseUrl: cfg.providers.gemini.baseUrl,
      },
      openai: {
        configured: openaiReady,
        model: cfg.providers.openai.model,
        advancedModel: cfg.providers.openai.advancedModel,
        baseUrl: cfg.providers.openai.baseUrl,
      },
    },
    routing: cfg.routing,
    fallbackEnabled: cfg.fallbackEnabled,
    escalationEnabled: cfg.escalationEnabled,
    crossValidationEnabled: cfg.crossValidationEnabled,
    timeoutMs: cfg.timeoutMs,
    maxRetries: cfg.maxRetries,
    errors,
    warnings,
  };
}
