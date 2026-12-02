import { getEnvVar, type CloudflareWorkerEnv } from "@/lib/cloudflare-env";

export type AiProviderId = "gemini" | "openai";

export type AiTask =
  | "interview"
  | "context_management"
  | "question_generation"
  | "research_assistant"
  | "response_extraction"
  | "theme_analysis"
  | "insight_generation"
  | "report_generation";

export interface ProviderEndpointConfig {
  provider: AiProviderId;
  configured: boolean;
  apiKey: string;
  model: string;
  baseUrl: string;
}

export interface TaskRouteConfig {
  primary: AiProviderId;
  fallback: AiProviderId;
}

export interface AiSystemConfig {
  providers: Record<AiProviderId, ProviderEndpointConfig>;
  routing: Record<AiTask, TaskRouteConfig>;
  fallbackEnabled: boolean;
  crossValidationEnabled: boolean;
  timeoutMs: number;
  maxRetries: number;
}

export interface AiConfigurationStatus {
  valid: boolean;
  mode: "dual_live" | "single_live" | "demo_fallback";
  anyConfigured: boolean;
  providers: Record<
    AiProviderId,
    {
      configured: boolean;
      model: string;
      baseUrl: string;
    }
  >;
  routing: Record<AiTask, TaskRouteConfig>;
  fallbackEnabled: boolean;
  crossValidationEnabled: boolean;
  timeoutMs: number;
  maxRetries: number;
  errors: string[];
  warnings: string[];
}

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_GEMINI_BASE_URL =
  "https://generativelanguage.googleapis.com/v1beta";

export const DEFAULT_OPENAI_MODEL = "gpt-4o-mini";
export const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";

/**
 * Default task-based provider assignments:
 * - Gemini: conversational interviewing, adaptive questioning, contextual follow-ups, natural-language interaction
 * - OpenAI: structured response extraction, research synthesis, analytical interpretation, evidence-based reporting
 * Every assignment can be overridden via environment variables.
 */
export const DEFAULT_TASK_ROUTING: Record<AiTask, AiProviderId> = {
  interview: "gemini",
  context_management: "gemini",
  question_generation: "gemini",
  research_assistant: "gemini",
  response_extraction: "openai",
  theme_analysis: "openai",
  insight_generation: "openai",
  report_generation: "openai",
};

const TASK_ENV_KEYS: Record<AiTask, keyof CloudflareWorkerEnv> = {
  interview: "AI_PROVIDER_INTERVIEW",
  context_management: "AI_PROVIDER_CONTEXT",
  question_generation: "AI_PROVIDER_QUESTION_GEN",
  research_assistant: "AI_PROVIDER_ASSISTANT",
  response_extraction: "AI_PROVIDER_EXTRACTION",
  theme_analysis: "AI_PROVIDER_THEME_ANALYSIS",
  insight_generation: "AI_PROVIDER_INSIGHT_GEN",
  report_generation: "AI_PROVIDER_REPORT_GEN",
};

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
    geminiModel,
    geminiBaseUrl,
    openaiKey,
    legacyAiKey,
    openaiModel,
    legacyAiModel,
    openaiBaseUrl,
    legacyAiBaseUrl,
    fallbackRaw,
    crossValidateRaw,
    timeoutRaw,
    retriesRaw,
  ] = await Promise.all([
    getEnvVar("GEMINI_API_KEY"),
    getEnvVar("GEMINI_MODEL"),
    getEnvVar("GEMINI_BASE_URL"),
    getEnvVar("OPENAI_API_KEY"),
    getEnvVar("AI_API_KEY"),
    getEnvVar("OPENAI_MODEL"),
    getEnvVar("AI_MODEL"),
    getEnvVar("OPENAI_BASE_URL"),
    getEnvVar("AI_BASE_URL"),
    getEnvVar("AI_FALLBACK_ENABLED"),
    getEnvVar("AI_CROSS_VALIDATE_ENABLED"),
    getEnvVar("AI_TIMEOUT_MS"),
    getEnvVar("AI_MAX_RETRIES"),
  ]);

  const resolvedGeminiKey = geminiKey ?? "";
  const resolvedOpenAiKey = openaiKey || legacyAiKey || "";

  const routingEntries = await Promise.all(
    (Object.keys(DEFAULT_TASK_ROUTING) as AiTask[]).map(async (task) => {
      const envVal = await getEnvVar(TASK_ENV_KEYS[task]);
      const primary = parseProvider(envVal, DEFAULT_TASK_ROUTING[task]);
      return [task, { primary, fallback: otherProvider(primary) }] as const;
    })
  );

  const routing = Object.fromEntries(routingEntries) as Record<
    AiTask,
    TaskRouteConfig
  >;

  return {
    providers: {
      gemini: {
        provider: "gemini",
        configured: resolvedGeminiKey.length > 0,
        apiKey: resolvedGeminiKey,
        model: geminiModel || DEFAULT_GEMINI_MODEL,
        baseUrl: (geminiBaseUrl || DEFAULT_GEMINI_BASE_URL).replace(/\/+$/, ""),
      },
      openai: {
        provider: "openai",
        configured: resolvedOpenAiKey.length > 0,
        apiKey: resolvedOpenAiKey,
        model: openaiModel || legacyAiModel || DEFAULT_OPENAI_MODEL,
        baseUrl: (
          openaiBaseUrl ||
          legacyAiBaseUrl ||
          DEFAULT_OPENAI_BASE_URL
        ).replace(/\/+$/, ""),
      },
    },
    routing,
    fallbackEnabled: parseBool(fallbackRaw, true),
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

  // Guard against misconfigured URLs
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

    if (!endpoint.model || endpoint.model.trim().length < 2) {
      errors.push(`${provider.toUpperCase()}_MODEL must be a non-empty model identifier.`);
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
      "Neither GEMINI_API_KEY nor OPENAI_API_KEY is configured. CCR Forms is operating in safe Demo Fallback mode until at least one provider secret is set server-side."
    );
  } else if (!geminiReady) {
    warnings.push(
      cfg.fallbackEnabled
        ? "GEMINI_API_KEY is not configured. Conversational tasks will automatically fall back to OpenAI."
        : "GEMINI_API_KEY is not configured and AI_FALLBACK_ENABLED=false; conversational tasks will use Demo Fallback."
    );
  } else if (!openaiReady) {
    warnings.push(
      cfg.fallbackEnabled
        ? "OPENAI_API_KEY is not configured. Analytical tasks will automatically fall back to Gemini."
        : "OPENAI_API_KEY is not configured and AI_FALLBACK_ENABLED=false; analytical tasks will use Demo Fallback."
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
    providers: {
      gemini: {
        configured: geminiReady,
        model: cfg.providers.gemini.model,
        baseUrl: cfg.providers.gemini.baseUrl,
      },
      openai: {
        configured: openaiReady,
        model: cfg.providers.openai.model,
        baseUrl: cfg.providers.openai.baseUrl,
      },
    },
    routing: cfg.routing,
    fallbackEnabled: cfg.fallbackEnabled,
    crossValidationEnabled: cfg.crossValidationEnabled,
    timeoutMs: cfg.timeoutMs,
    maxRetries: cfg.maxRetries,
    errors,
    warnings,
  };
}
