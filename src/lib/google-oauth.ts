import crypto from "node:crypto";
import { getEnvVar } from "@/lib/cloudflare-env";

export const GOOGLE_OAUTH_COOKIE = "ccr_google_oauth";
export const GOOGLE_OAUTH_MAX_AGE_SECONDS = 600; // 10 minutes

export interface GoogleOAuthStatePayload {
  state: string;
  codeVerifier: string;
  mode: "signin" | "signup";
  next: string | null;
  redirectUri: string;
}

export function resolveRequestOrigin(req: Request): string {
  const url = new URL(req.url);
  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (forwardedHost) {
    const proto = forwardedProto || url.protocol.replace(":", "") || "https";
    return `${proto}://${forwardedHost}`;
  }
  return url.origin;
}

export async function resolveGoogleRedirectUri(req: Request): Promise<string> {
  const explicit = await getEnvVar("GOOGLE_REDIRECT_URI");
  if (explicit) return explicit;
  return `${resolveRequestOrigin(req)}/api/auth/google/callback`;
}

export function sanitizeNextPath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return null;
  }
  return trimmed;
}

export function createPkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");
  return { codeVerifier, codeChallenge };
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export const GOOGLE_AUTH_ERROR_MESSAGES: Record<string, string> = {
  google_not_configured:
    "Google Sign-In is not configured on this server yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to enable it.",
  google_cancelled: "Google sign-in was cancelled.",
  google_invalid_state:
    "Your Google sign-in session expired or could not be verified. Please try again.",
  google_email_unverified:
    "Your Google account email must be verified before signing in to CCR Forms.",
  google_failed: "Unable to complete Google sign-in. Please try again.",
};
