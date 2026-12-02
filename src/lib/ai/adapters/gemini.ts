import { resolveSupportedReasoning } from "../config";
import {
  AiProviderError,
  sanitizeErrorMessage,
  type AiCompletionRequest,
  type AiCompletionResponse,
  type AiProviderAdapter,
} from "./types";

interface GeminiApiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
    finishReason?: string;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    cachedContentTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

function buildGeminiBody(
  req: AiCompletionRequest,
  includeReasoning: boolean
): Record<string, unknown> {
  const supportedEffort = includeReasoning
    ? resolveSupportedReasoning("gemini", req.model, req.reasoningEffort)
    : undefined;

  const thinkingConfig = supportedEffort
    ? {
        thinkingBudget: supportedEffort === "high" ? 2048 : 1024,
      }
    : undefined;

  return {
    systemInstruction: {
      parts: [{ text: req.systemPrompt }],
    },
    contents: [
      {
        role: "user",
        parts: [{ text: req.userPrompt }],
      },
    ],
    generationConfig: {
      temperature: req.temperature ?? 0.35,
      maxOutputTokens: req.maxTokens ?? 1600,
      ...(req.jsonMode ? { responseMimeType: "application/json" } : {}),
      ...(thinkingConfig ? { thinkingConfig } : {}),
    },
  };
}

export const geminiAdapter: AiProviderAdapter = {
  provider: "gemini",

  async complete(req: AiCompletionRequest): Promise<AiCompletionResponse> {
    if (!req.apiKey) {
      throw new AiProviderError({
        provider: "gemini",
        code: "UNCONFIGURED",
        message: "GEMINI_API_KEY is not configured.",
        retryable: false,
      });
    }

    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), req.timeoutMs);

    try {
      const url = `${req.baseUrl}/models/${encodeURIComponent(req.model)}:generateContent`;

      const sendRequest = async (includeReasoning: boolean) =>
        fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            // Pass key via header so it never appears in URL logs
            "x-goog-api-key": req.apiKey,
          },
          signal: controller.signal,
          body: JSON.stringify(buildGeminiBody(req, includeReasoning)),
        });

      let res = await sendRequest(true);

      // If endpoint rejects optional thinkingConfig with 400, retry once without reasoning parameter
      if (res.status === 400 && req.reasoningEffort) {
        res = await sendRequest(false);
      }

      clearTimeout(timer);

      if (!res.ok) {
        let errDetail = `Gemini API returned HTTP ${res.status}`;
        try {
          const errJson = (await res.json()) as GeminiApiResponse;
          if (errJson?.error?.message) {
            errDetail = `Gemini API HTTP ${res.status}: ${sanitizeErrorMessage(
              errJson.error.message,
              req.apiKey
            )}`;
          }
        } catch {
          // ignore body parse failure
        }

        if (res.status === 401 || res.status === 403) {
          throw new AiProviderError({
            provider: "gemini",
            code: "AUTH_ERROR",
            status: res.status,
            message: errDetail,
            retryable: false,
          });
        }
        if (res.status === 404) {
          throw new AiProviderError({
            provider: "gemini",
            code: "MODEL_UNAVAILABLE",
            status: res.status,
            message: `Model "${req.model}" is unavailable on Gemini endpoint (${errDetail}).`,
            retryable: false,
          });
        }
        if (res.status === 429) {
          throw new AiProviderError({
            provider: "gemini",
            code: "RATE_LIMITED",
            status: res.status,
            message: errDetail,
            retryable: true,
          });
        }
        throw new AiProviderError({
          provider: "gemini",
          code: "PROVIDER_HTTP_ERROR",
          status: res.status,
          message: errDetail,
          retryable: res.status >= 500 || res.status === 408,
        });
      }

      const json = (await res.json()) as GeminiApiResponse;
      const candidate = json.candidates?.[0];
      const parts = candidate?.content?.parts ?? [];
      const content = parts
        .map((p) => (typeof p.text === "string" ? p.text : ""))
        .join("")
        .trim();

      if (!content) {
        throw new AiProviderError({
          provider: "gemini",
          code: "EMPTY_RESPONSE",
          message: `Gemini returned an empty response (finishReason=${candidate?.finishReason ?? "unknown"}).`,
          retryable: true,
        });
      }

      const promptTokens = json.usageMetadata?.promptTokenCount ?? 0;
      const cachedTokens = json.usageMetadata?.cachedContentTokenCount ?? 0;
      const completionTokens = json.usageMetadata?.candidatesTokenCount ?? 0;
      const totalTokens =
        json.usageMetadata?.totalTokenCount ?? promptTokens + completionTokens;

      return {
        content,
        provider: "gemini",
        model: req.model,
        promptTokens,
        completionTokens,
        cachedTokens,
        totalTokens,
        latencyMs: Date.now() - started,
        finishReason: candidate?.finishReason,
      };
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof AiProviderError) throw err;

      const isAbort =
        err instanceof Error &&
        (err.name === "AbortError" || /aborted|timeout/i.test(err.message));

      throw new AiProviderError({
        provider: "gemini",
        code: isAbort ? "TIMEOUT" : "NETWORK_ERROR",
        message: isAbort
          ? `Gemini request timed out after ${req.timeoutMs}ms.`
          : sanitizeErrorMessage(
              err instanceof Error ? err.message : "Gemini network error",
              req.apiKey
            ),
        retryable: true,
      });
    }
  },
};
