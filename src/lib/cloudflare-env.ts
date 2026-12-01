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
  AI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  AI_BASE_URL?: string;
  OPENAI_BASE_URL?: string;
  AI_MODEL?: string;
  AI_TIMEOUT_MS?: string;
  NEXT_PUBLIC_SUPABASE_URL?: string;
  NEXT_PUBLIC_SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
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

export async function getEnvVar(key: keyof CloudflareWorkerEnv): Promise<string | undefined> {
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
