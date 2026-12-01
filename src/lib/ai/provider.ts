import { z } from "zod";
import { getEnvVar } from "@/lib/cloudflare-env";

export interface AiProviderConfig {
  configured: boolean;
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
}

export async function getAiConfig(): Promise<AiProviderConfig> {
  const apiKey =
    (await getEnvVar("AI_API_KEY")) ||
    (await getEnvVar("OPENAI_API_KEY")) ||
    "";
  const baseUrl = (
    (await getEnvVar("AI_BASE_URL")) ||
    (await getEnvVar("OPENAI_BASE_URL")) ||
    "https://api.openai.com/v1"
  ).replace(/\/+$/, "");
  const model = (await getEnvVar("AI_MODEL")) || "gpt-4o-mini";
  const rawTimeout = await getEnvVar("AI_TIMEOUT_MS");
  const timeoutMs = Math.max(5000, Number(rawTimeout || 25000) || 25000);

  return {
    configured: apiKey.length > 0,
    apiKey,
    baseUrl,
    model,
    timeoutMs,
  };
}

export async function isAiConfigured(): Promise<boolean> {
  return (await getAiConfig()).configured;
}

const callTimestamps: number[] = [];
const MAX_CALLS_PER_MINUTE = 60;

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
  model: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  simulated: boolean;
  timestamp: string;
}

const recentUsageLog: AiUsageRecord[] = [];

export function recordAiUsage(entry: AiUsageRecord): void {
  recentUsageLog.unshift(entry);
  if (recentUsageLog.length > 50) recentUsageLog.pop();
}

export function getRecentAiUsage(): AiUsageRecord[] {
  return [...recentUsageLog];
}

function extractJsonObject(raw: string): string {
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

export async function callStructuredAi<T>(params: {
  service: string;
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T>;
  temperature?: number;
  maxTokens?: number;
}): Promise<{ data: T; model: string } | null> {
  const cfg = await getAiConfig();
  if (!cfg.configured) {
    return null;
  }

  checkRateLimit();
  const started = Date.now();
  const maxAttempts = 2;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
    try {
      const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: cfg.model,
          temperature: params.temperature ?? 0.3,
          max_tokens: params.maxTokens ?? 1400,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: params.systemPrompt },
            { role: "user", content: params.userPrompt },
          ],
        }),
      });

      clearTimeout(timer);

      if (!res.ok) {
        if (attempt < maxAttempts && res.status >= 500) {
          await new Promise((r) => setTimeout(r, 600 * attempt));
          continue;
        }
        throw new Error(`AI provider returned HTTP ${res.status}`);
      }

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const content = json.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error("Empty response from AI provider");
      }

      const parsedJson = JSON.parse(extractJsonObject(content));
      const validated = params.schema.safeParse(parsedJson);
      if (!validated.success) {
        if (attempt < maxAttempts) continue;
        throw new Error(
          `AI output failed schema validation: ${validated.error.issues[0]?.message}`
        );
      }

      recordAiUsage({
        service: params.service,
        model: cfg.model,
        promptTokens: json.usage?.prompt_tokens ?? 0,
        completionTokens: json.usage?.completion_tokens ?? 0,
        latencyMs: Date.now() - started,
        simulated: false,
        timestamp: new Date().toISOString(),
      });

      return { data: validated.data, model: cfg.model };
    } catch (err) {
      clearTimeout(timer);
      if (attempt >= maxAttempts) {
        console.warn(
          `[AI:${params.service}] Live call failed, falling back safely:`,
          err instanceof Error ? err.message : err
        );
        return null;
      }
    }
  }
  return null;
}
