import { z } from "zod";
import {
  getAiSystemConfig,
  OFFICIAL_MODEL_CATALOGUE,
  validateAiConfiguration,
  type AiConfigurationStatus,
  type AiProviderId,
  type AiSystemConfig,
  type AiTask,
  type EscalationReason,
  type ModelTier,
  type ReasoningEffort,
} from "./config";
import {
  crossValidateAnalysis,
  executeStructuredAi,
  getAiUsageSummary,
  getRecentAiUsage,
  recordAiUsage,
  testProviderConnectivity,
  type AiUsageRecord,
  type CrossValidationReview,
  type StructuredAiResult,
} from "./orchestrator";

export {
  crossValidateAnalysis,
  executeStructuredAi,
  getAiSystemConfig,
  getAiUsageSummary,
  getRecentAiUsage,
  OFFICIAL_MODEL_CATALOGUE,
  recordAiUsage,
  testProviderConnectivity,
  validateAiConfiguration,
  type AiConfigurationStatus,
  type AiProviderId,
  type AiSystemConfig,
  type AiTask,
  type AiUsageRecord,
  type CrossValidationReview,
  type EscalationReason,
  type ModelTier,
  type ReasoningEffort,
  type StructuredAiResult,
};

export interface AiProviderConfig {
  configured: boolean;
  mode: AiConfigurationStatus["mode"];
  catalogue: AiConfigurationStatus["catalogue"];
  baseUrl: string;
  model: string;
  timeoutMs: number;
  providers: AiConfigurationStatus["providers"];
  routing: AiConfigurationStatus["routing"];
  fallbackEnabled: boolean;
  escalationEnabled: boolean;
  crossValidationEnabled: boolean;
  maxRetries: number;
  errors: string[];
  warnings: string[];
}

export async function getAiConfig(): Promise<AiProviderConfig> {
  const status = await validateAiConfiguration();
  const activePrimary = status.providers.openai.configured
    ? status.providers.openai
    : status.providers.gemini;
  return {
    configured: status.anyConfigured,
    mode: status.mode,
    catalogue: status.catalogue,
    baseUrl: activePrimary.baseUrl,
    model: activePrimary.model,
    timeoutMs: status.timeoutMs,
    providers: status.providers,
    routing: status.routing,
    fallbackEnabled: status.fallbackEnabled,
    escalationEnabled: status.escalationEnabled,
    crossValidationEnabled: status.crossValidationEnabled,
    maxRetries: status.maxRetries,
    errors: status.errors,
    warnings: status.warnings,
  };
}

export async function isAiConfigured(): Promise<boolean> {
  const status = await validateAiConfiguration();
  return status.anyConfigured;
}

/**
 * Legacy helper retained for backward compatibility; routes through executeStructuredAi.
 */
export async function callStructuredAi<T>(params: {
  service: string;
  task?: AiTask;
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T>;
  temperature?: number;
  maxTokens?: number;
  providerOverride?: AiProviderId;
}): Promise<StructuredAiResult<T> | null> {
  return executeStructuredAi({
    service: params.service,
    task: params.task ?? "response_extraction",
    systemPrompt: params.systemPrompt,
    userPrompt: params.userPrompt,
    schema: params.schema,
    temperature: params.temperature,
    maxTokens: params.maxTokens,
    providerOverride: params.providerOverride,
  });
}
