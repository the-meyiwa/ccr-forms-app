import type { AiProviderId, ReasoningEffort } from "../config";

export interface AiCompletionRequest {
  systemPrompt: string;
  userPrompt: string;
  model: string;
  baseUrl: string;
  apiKey: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs: number;
  jsonMode?: boolean;
  reasoningEffort?: ReasoningEffort;
}

export interface AiCompletionResponse {
  content: string;
  provider: AiProviderId;
  model: string;
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number;
  totalTokens: number;
  latencyMs: number;
  finishReason?: string;
}

export type AiErrorCode =
  | "AUTH_ERROR"
  | "MODEL_UNAVAILABLE"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "NETWORK_ERROR"
  | "PROVIDER_HTTP_ERROR"
  | "EMPTY_RESPONSE"
  | "INVALID_JSON"
  | "SCHEMA_VALIDATION_ERROR"
  | "UNCONFIGURED";

export class AiProviderError extends Error {
  readonly provider: AiProviderId;
  readonly code: AiErrorCode;
  readonly status?: number;
  readonly retryable: boolean;

  constructor(params: {
    provider: AiProviderId;
    code: AiErrorCode;
    message: string;
    status?: number;
    retryable: boolean;
  }) {
    super(params.message);
    this.name = "AiProviderError";
    this.provider = params.provider;
    this.code = params.code;
    this.status = params.status;
    this.retryable = params.retryable;
  }
}

export interface AiProviderAdapter {
  readonly provider: AiProviderId;
  complete(req: AiCompletionRequest): Promise<AiCompletionResponse>;
}

/**
 * Removes potential key fragments or authorization strings from error logs.
 */
export function sanitizeErrorMessage(msg: string, secret?: string): string {
  let clean = msg;
  if (secret && secret.length >= 6) {
    clean = clean.split(secret).join("[REDACTED]");
  }
  return clean
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, "Bearer [REDACTED]")
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, "[REDACTED_GEMINI_KEY]")
    .replace(/sk-[A-Za-z0-9\-_]{16,}/g, "[REDACTED_OPENAI_KEY]");
}
