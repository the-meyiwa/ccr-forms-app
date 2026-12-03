export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  run(): Promise<unknown>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<unknown[]>;
  exec(query: string): Promise<unknown>;
}

export interface R2ObjectBodyLike {
  arrayBuffer(): Promise<ArrayBuffer>;
  httpMetadata?: { contentType?: string };
}

export interface R2BucketLike {
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | string,
    options?: { httpMetadata?: { contentType?: string } }
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectBodyLike | null>;
  delete(key: string): Promise<void>;
}

export interface CloudflareWorkerEnv {
  DB?: D1DatabaseLike;
  UPLOADS?: R2BucketLike;

  // Server-side AI Provider Secrets (NEVER expose via NEXT_PUBLIC_*)
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  /** @deprecated Legacy alias for OPENAI_API_KEY */
  AI_API_KEY?: string;

  // Model & Endpoint Configuration (Official CCR Forms Model Catalogue)
  GEMINI_PRIMARY_MODEL?: string;
  GEMINI_ADVANCED_MODEL?: string;
  GEMINI_MODEL?: string;
  GEMINI_BASE_URL?: string;
  OPENAI_PRIMARY_MODEL?: string;
  OPENAI_ADVANCED_MODEL?: string;
  OPENAI_MODEL?: string;
  OPENAI_BASE_URL?: string;
  /** @deprecated Legacy aliases */
  AI_BASE_URL?: string;
  AI_MODEL?: string;

  // Task-based AI Routing Configuration ("gemini" | "openai")
  AI_PROVIDER_INTERVIEW?: string;
  AI_PROVIDER_CLARIFICATION?: string;
  AI_PROVIDER_CONTEXT?: string;
  AI_PROVIDER_QUESTION_GEN?: string;
  AI_PROVIDER_ASSISTANT?: string;
  AI_PROVIDER_EXTRACTION?: string;
  AI_PROVIDER_THEME_ANALYSIS?: string;
  AI_PROVIDER_INSIGHT_GEN?: string;
  AI_PROVIDER_COMPLEX_CONTEXT?: string;
  AI_PROVIDER_CROSS_RESPONDENT?: string;
  AI_PROVIDER_REPORT_GEN?: string;

  // Orchestration Controls
  AI_FALLBACK_ENABLED?: string;
  AI_ESCALATION_ENABLED?: string;
  AI_CROSS_VALIDATE_ENABLED?: string;
  AI_TIMEOUT_MS?: string;
  AI_MAX_RETRIES?: string;

  // Deployment & Version Metadata
  NEXT_PUBLIC_APP_VERSION?: string;
  NEXT_PUBLIC_BUILD_ID?: string;
  NEXT_PUBLIC_DEPLOYED_AT?: string;
  APP_RELEASE_NOTES?: string;

  // Optional Google OAuth 2.0 / OIDC (configure secrets via Worker Secrets or .env.local)
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;

  // Optional Supabase & App URL
  NEXT_PUBLIC_SUPABASE_URL?: string;
  NEXT_PUBLIC_SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  NEXT_PUBLIC_APP_URL?: string;
}

let cachedEnv: CloudflareWorkerEnv | null | undefined;

export async function getCloudflareEnv(): Promise<CloudflareWorkerEnv | null> {
  if (cachedEnv !== undefined) return cachedEnv;
  try {
    // Dynamic specifier prevents Node/Next.js bundlers from failing when not running in workerd
    const modName = ["cloudflare", "workers"].join(":");
    const mod = (await import(/* webpackIgnore: true */ /* @vite-ignore */ modName)) as {
      env?: CloudflareWorkerEnv;
    };
    cachedEnv = mod?.env ?? null;
    return cachedEnv;
  } catch {
    cachedEnv = null;
    return null;
  }
}

export async function getEnvVar(
  key: keyof CloudflareWorkerEnv
): Promise<string | undefined> {
  const cfEnv = await getCloudflareEnv();
  const cfVal = cfEnv?.[key];
  if (typeof cfVal === "string" && cfVal.trim().length > 0) {
    return cfVal.trim();
  }
  const nodeVal = process.env[key];
  if (typeof nodeVal === "string" && nodeVal.trim().length > 0) {
    return nodeVal.trim();
  }
  return undefined;
}
