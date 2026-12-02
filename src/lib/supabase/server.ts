import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getEnvVar } from "@/lib/cloudflare-env";

export async function isSupabaseConfigured(): Promise<boolean> {
  const url = await getEnvVar("NEXT_PUBLIC_SUPABASE_URL");
  const key = await getEnvVar("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  return Boolean(url && key);
}

/**
 * Server-side Supabase client using the publishable key (respects Row Level Security).
 */
export async function getSupabasePublishableClient(): Promise<SupabaseClient | null> {
  const url = await getEnvVar("NEXT_PUBLIC_SUPABASE_URL");
  const anonKey = await getEnvVar("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (!url || !anonKey) return null;
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Privileged server-side Supabase client (never imported by client components).
 * Uses SUPABASE_SERVICE_ROLE_KEY strictly on the server when configured.
 */
export async function getSupabaseServerClient(): Promise<SupabaseClient | null> {
  const url = await getEnvVar("NEXT_PUBLIC_SUPABASE_URL");
  const serviceKey = await getEnvVar("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
