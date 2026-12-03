import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getEnvVar } from "@/lib/cloudflare-env";
import {
  createPkcePair,
  GOOGLE_OAUTH_COOKIE,
  GOOGLE_OAUTH_MAX_AGE_SECONDS,
  resolveGoogleRedirectUri,
  resolveRequestOrigin,
  sanitizeNextPath,
  type GoogleOAuthStatePayload,
} from "@/lib/google-oauth";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const mode = url.searchParams.get("mode") === "signup" ? "signup" : "signin";
  const next = sanitizeNextPath(url.searchParams.get("next"));
  const origin = resolveRequestOrigin(req);
  const fallbackPage = mode === "signup" ? "/auth/signup" : "/";

  const [clientId, clientSecret] = await Promise.all([
    getEnvVar("GOOGLE_CLIENT_ID"),
    getEnvVar("GOOGLE_CLIENT_SECRET"),
  ]);

  if (!clientId || !clientSecret) {
    return NextResponse.redirect(
      new URL(`${fallbackPage}?auth_error=google_not_configured`, origin)
    );
  }

  const redirectUri = await resolveGoogleRedirectUri(req);
  const state = crypto.randomBytes(32).toString("hex");
  const { codeVerifier, codeChallenge } = createPkcePair();

  const payload: GoogleOAuthStatePayload = {
    state,
    codeVerifier,
    mode,
    next,
    redirectUri,
  };

  const cookieStore = await cookies();
  cookieStore.set(GOOGLE_OAUTH_COOKIE, JSON.stringify(payload), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: GOOGLE_OAUTH_MAX_AGE_SECONDS,
  });

  const authParams = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  });

  return NextResponse.redirect(`${GOOGLE_AUTH_URL}?${authParams.toString()}`);
}
