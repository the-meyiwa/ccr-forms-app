import { resolveSupportedReasoning } from "../config";
import {
  AiProviderError,
  sanitizeErrorMessage,
  type AiCompletionRequest,
  type AiCompletionResponse,
  type AiProviderAdapter,
} from "./types";

interface OpenAiChatResponse {
  choices?: Array<{
    message?: { content?: string | null };
    finish_reason?: string;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    prompt_tokens_details?: {
      cached_tokens?: number;
    };
  };
  error?: {
    message?: string;
    type?: string;
    code?: string;
  };
}

/**
 * Reasoning-capable OpenAI models (gpt-6.2-sol, gpt-6.2-astra, gpt-5*, o1/o3/o4)
 * require `max_completion_tokens` instead of `max_tokens` and do not accept
 * custom `temperature` values other than the model default.
 */
function isOpenAiReasoningModel(model: string): boolean {
  const m = model.trim().toLowerCase();
  return /^(gpt-6|gpt-5|o1|o3|o4)/.test(m);
}

function buildOpenAiPayload(
  req: AiCompletionRequest,
  includeReasoning: boolean
): Record<string, unknown> {
  const reasoningModel = isOpenAiReasoningModel(req.model);

  const payload: Record<string, unknown> = {
    model: req.model,
    messages: [
      { role: "system", content: req.systemPrompt },
      { role: "user", content: req.userPrompt },
    ],
  };

  if (reasoningModel) {
    // Allow sufficient token headroom for internal reasoning + final structured JSON
    const requested = req.maxTokens ?? 1600;
    payload.max_completion_tokens = Math.min(8192, Math.max(requested * 2, 2048));
  } else {
    payload.temperature = req.temperature ?? 0.25;
    payload.max_tokens = req.maxTokens ?? 1600;
  }

  if (req.jsonMode) {
    payload.response_format = { type: "json_object" };
  }

  if (includeReasoning) {
    const supportedEffort = resolveSupportedReasoning(
      "openai",
      req.model,
      req.reasoningEffort
    );
    if (supportedEffort) {
      payload.reasoning_effort = supportedEffort === "pro" ? "high" : supportedEffort;
    }
  }

  return payload;
}

export const openaiAdapter: AiProviderAdapter = {
  provider: "openai",

  async complete(req: AiCompletionRequest): Promise<AiCompletionResponse> {
    if (!req.apiKey) {
      throw new AiProviderError({
        provider: "openai",
        code: "UNCONFIGURED",
        message: "OPENAI_API_KEY is not configured.",
        retryable: false,
      });
    }

    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), req.timeoutMs);

    try {
      const url = `${req.baseUrl}/chat/completions`;
      const sendRequest = async (includeReasoning: boolean) =>
        fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${req.apiKey}`,
          },
          signal: controller.signal,
          body: JSON.stringify(buildOpenAiPayload(req, includeReasoning)),
        });

      let res = await sendRequest(true);
      if (res.status === 400 && req.reasoningEffort) {
        res = await sendRequest(false);
      }

      clearTimeout(timer);

      if (!res.ok) {
        let errDetail = `OpenAI API returned HTTP ${res.status}`;
        try {
          const errJson = (await res.json()) as OpenAiChatResponse;
          if (errJson?.error?.message) {
            errDetail = `OpenAI API HTTP ${res.status}: ${sanitizeErrorMessage(
              errJson.error.message,
              req.apiKey
            )}`;
          }
        } catch {
          // ignore body parse failure
        }

        if (res.status === 401 || res.status === 403) {
          throw new AiProviderError({
            provider: "openai",
            code: "AUTH_ERROR",
            status: res.status,
            message: errDetail,
            retryable: false,
          });
        }
        if (res.status === 404) {
          throw new AiProviderError({
            provider: "openai",
            code: "MODEL_UNAVAILABLE",
            status: res.status,
            message: `Model "${req.model}" is unavailable on OpenAI endpoint (${errDetail}).`,
            retryable: false,
          });
        }
        if (res.status === 429) {
          throw new AiProviderError({
            provider: "openai",
            code: "RATE_LIMITED",
            status: res.status,
            message: errDetail,
            retryable: true,
          });
        }
        throw new AiProviderError({
          provider: "openai",
          code: "PROVIDER_HTTP_ERROR",
          status: res.status,
          message: errDetail,
          retryable: res.status >= 500 || res.status === 408,
        });
      }

      const json = (await res.json()) as OpenAiChatResponse;
      const choice = json.choices?.[0];
      const content = (choice?.message?.content ?? "").trim();

      if (!content) {
        throw new AiProviderError({
          provider: "openai",
          code: "EMPTY_RESPONSE",
          message: `OpenAI returned an empty response (finish_reason=${choice?.finish_reason ?? "unknown"}).`,
          retryable: true,
        });
      }

      const promptTokens = json.usage?.prompt_tokens ?? 0;
      const cachedTokens = json.usage?.prompt_tokens_details?.cached_tokens ?? 0;
      const completionTokens = json.usage?.completion_tokens ?? 0;
      const totalTokens =
        json.usage?.total_tokens ?? promptTokens + completionTokens;

      return {
        content,
        provider: "openai",
        model: req.model,
        promptTokens,
        completionTokens,
        cachedTokens,
        totalTokens,
        latencyMs: Date.now() - started,
        finishReason: choice?.finish_reason,
      };
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof AiProviderError) throw err;

      const isAbort =
        err instanceof Error &&
        (err.name === "AbortError" || /aborted|timeout/i.test(err.message));

      throw new AiProviderError({
        provider: "openai",
        code: isAbort ? "TIMEOUT" : "NETWORK_ERROR",
        message: isAbort
          ? `OpenAI request timed out after ${req.timeoutMs}ms.`
          : sanitizeErrorMessage(
              err instanceof Error ? err.message : "OpenAI network error",
              req.apiKey
            ),
        retryable: true,
      });
    }
  },
};
