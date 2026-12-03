import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getEnvVar } from "@/lib/cloudflare-env";
import { signInWithGoogle } from "@/lib/auth";
import {
  GOOGLE_OAUTH_COOKIE,
  resolveRequestOrigin,
  sanitizeNextPath,
  timingSafeEqualStrings,
  type GoogleOAuthStatePayload,
} from "@/lib/google-oauth";

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const origin = resolveRequestOrigin(req);
  const cookieStore = await cookies();
  const rawStateCookie = cookieStore.get(GOOGLE_OAUTH_COOKIE)?.value;

  // Always clear single-use OAuth state cookie immediately
  cookieStore.delete(GOOGLE_OAUTH_COOKIE);

  let saved: GoogleOAuthStatePayload | null = null;
  if (rawStateCookie) {
    try {
      saved = JSON.parse(rawStateCookie) as GoogleOAuthStatePayload;
    } catch {
      saved = null;
    }
  }

  const fallbackPage = saved?.mode === "signup" ? "/auth/signup" : "/";

  const oauthError = url.searchParams.get("error");
  if (oauthError) {
    const code = oauthError === "access_denied" ? "google_cancelled" : "google_failed";
    return NextResponse.redirect(new URL(`${fallbackPage}?auth_error=${code}`, origin));
  }

  const code = url.searchParams.get("code");
  const returnedState = url.searchParams.get("state");

  if (
    !saved ||
    !code ||
    !returnedState ||
    !saved.state ||
    !saved.codeVerifier ||
    !timingSafeEqualStrings(saved.state, returnedState)
  ) {
    return NextResponse.redirect(
      new URL(`${fallbackPage}?auth_error=google_invalid_state`, origin)
    );
  }

  const [clientId, clientSecret] = await Promise.all([
    getEnvVar("GOOGLE_CLIENT_ID"),
    getEnvVar("GOOGLE_CLIENT_SECRET"),
  ]);

  if (!clientId || !clientSecret) {
    return NextResponse.redirect(
      new URL(`${fallbackPage}?auth_error=google_not_configured`, origin)
    );
  }

  try {
    // 1. Exchange authorization code + PKCE verifier for access token
    const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: saved.redirectUri,
        grant_type: "authorization_code",
        code_verifier: saved.codeVerifier,
      }).toString(),
    });

    if (!tokenRes.ok) {
      return NextResponse.redirect(
        new URL(`${fallbackPage}?auth_error=google_failed`, origin)
      );
    }

    const tokenData = (await tokenRes.json()) as { access_token?: string };
    if (!tokenData.access_token) {
      return NextResponse.redirect(
        new URL(`${fallbackPage}?auth_error=google_failed`, origin)
      );
    }

    // 2. Fetch verified OpenID Connect profile from Google
    const userInfoRes = await fetch(GOOGLE_USERINFO_URL, {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
      },
    });

    if (!userInfoRes.ok) {
      return NextResponse.redirect(
        new URL(`${fallbackPage}?auth_error=google_failed`, origin)
      );
    }

    const profile = (await userInfoRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };

    if (!profile.sub || !profile.email) {
      return NextResponse.redirect(
        new URL(`${fallbackPage}?auth_error=google_failed`, origin)
      );
    }

    if (profile.email_verified !== true) {
      return NextResponse.redirect(
        new URL(`${fallbackPage}?auth_error=google_email_unverified`, origin)
      );
    }

    // 3. Link or create CCR Forms user + workspace + HTTP-only session cookie
    const { session } = await signInWithGoogle({
      sub: profile.sub,
      email: profile.email,
      name: profile.name || profile.email.split("@")[0] || "Researcher",
      avatarUrl: profile.picture ?? null,
    });

    const safeNext = sanitizeNextPath(saved.next);
    const destination = session.user.onboarding_completed
      ? safeNext || "/dashboard"
      : "/onboarding";

    return NextResponse.redirect(new URL(destination, origin));
  } catch {
    return NextResponse.redirect(
      new URL(`${fallbackPage}?auth_error=google_failed`, origin)
    );
  }
}
