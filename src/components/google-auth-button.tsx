"use client";

import React, { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useToast } from "@/components/providers";

const ERROR_MESSAGES: Record<string, string> = {
  google_not_configured:
    "Google Sign-In is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in your server environment.",
  google_cancelled: "Google sign-in was cancelled.",
  google_invalid_state:
    "Your Google sign-in session expired or could not be verified. Please try again.",
  google_email_unverified:
    "Your Google account email must be verified before signing in.",
  google_failed: "Could not complete Google sign-in. Please try again.",
};

function GoogleIcon() {
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

/**
 * Surfaces any `?auth_error=...` query parameter from OAuth callback redirects
 * via the app toast system and strips it cleanly from the URL.
 */
export function useOAuthErrorNotice() {
  const { toast } = useToast();

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get("auth_error");
    if (!code) return;

    const message = ERROR_MESSAGES[code] ?? ERROR_MESSAGES.google_failed;
    toast({
      title: code === "google_cancelled" ? "Sign in cancelled" : "Google sign-in unavailable",
      description: message,
      variant: code === "google_cancelled" ? "default" : "error",
    });

    params.delete("auth_error");
    const nextSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
    window.history.replaceState({}, "", cleanUrl);
  }, [toast]);
}

export function GoogleAuthButton({
  mode = "signin",
  label,
}: {
  mode?: "signin" | "signup";
  label?: string;
}) {
  const [redirecting, setRedirecting] = useState(false);

  const href = `/api/auth/google?mode=${mode}`;
  const buttonLabel =
    label ?? (mode === "signup" ? "Sign up with Google" : "Continue with Google");

  return (
    <a
      href={href}
      onClick={() => setRedirecting(true)}
      aria-busy={redirecting}
      className="inline-flex h-9 w-full items-center justify-center gap-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-primary)] px-3.5 text-[13px] font-medium text-[var(--text-primary)] transition-colors duration-[110ms] hover:bg-[var(--bg-secondary)] active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14B8A6] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--bg-primary)]"
    >
      {redirecting ? (
        <Loader2 className="h-4 w-4 animate-spin text-[var(--text-secondary)]" />
      ) : (
        <GoogleIcon />
      )}
      <span>{redirecting ? "Connecting to Google..." : buttonLabel}</span>
    </a>
  );
}

export function AuthDivider({ label = "or continue with email" }: { label?: string }) {
  return (
    <div className="relative my-4 flex items-center" role="separator">
      <div className="flex-1 border-t border-[var(--border-primary)]" />
      <span className="px-2.5 text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
        {label}
      </span>
      <div className="flex-1 border-t border-[var(--border-primary)]" />
    </div>
  );
}
