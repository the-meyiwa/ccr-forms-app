"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Sun, Moon, Sparkles, MessageSquare, FileText, BarChart3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form-controls";
import { useTheme, useToast } from "@/components/providers";

export function LandingAuthPortal() {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const { toast } = useToast();
  const [email, setEmail] = useState("researcher@ccrforms.dev");
  const [password, setPassword] = useState("demo1234");
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "signin", email, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Sign in failed");
      router.push(data.user?.onboarding_completed ? "/dashboard" : "/onboarding");
      router.refresh();
    } catch (err) {
      toast({
        title: "Sign in failed",
        description: err instanceof Error ? err.message : "Please check your credentials.",
        variant: "error",
      });
    } finally {
      setLoading(false);
    }
  }

  async function handleDemoEnter() {
    setDemoLoading(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "demo" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Unable to open demo workspace");
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      toast({
        title: "Demo access failed",
        description: err instanceof Error ? err.message : "Please try again.",
        variant: "error",
      });
    } finally {
      setDemoLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] flex flex-col">
      <header className="border-b border-[var(--border-primary)]">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded border border-[var(--border-primary)] bg-[var(--btn-primary-bg)] text-[11px] font-bold tracking-tight text-[var(--btn-primary-fg)]">
              CCR
            </div>
            <span className="text-[14px] font-semibold tracking-tight">CCR Forms</span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Link href="/auth/signup">
              <Button variant="outline" size="sm">
                Create account
              </Button>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 items-center gap-10 px-4 py-12 sm:px-6 lg:grid-cols-12">
        <div className="lg:col-span-7 space-y-6">
          <div className="inline-flex items-center gap-2 rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2.5 py-1 text-[11px] font-medium uppercase tracking-wider text-[var(--text-secondary)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#14B8A6]" />
            Conversational · Contextual · Research
          </div>
          <h1 className="text-[28px] sm:text-[34px] font-semibold tracking-tight leading-[1.15]">
            Beyond collecting answers.
            <br />
            Understanding responses.
          </h1>
          <p className="max-w-xl text-[15px] leading-relaxed text-[var(--text-secondary)]">
            CCR Forms combines conventional structured forms with adaptive AI interviewing and
            evidence-linked research intelligence — without ever confusing AI interpretations
            with respondent facts.
          </p>

          <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-3">
            <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)]/50 p-3.5">
              <FileText className="h-4 w-4 text-[var(--text-primary)]" />
              <h2 className="mt-2.5 text-[13px] font-semibold">Structured Forms</h2>
              <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                15 question types, conditional branching, and respondent choice mode.
              </p>
            </div>
            <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)]/50 p-3.5">
              <MessageSquare className="h-4 w-4 text-[#14B8A6]" />
              <h2 className="mt-2.5 text-[13px] font-semibold">Adaptive Interviews</h2>
              <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                Contextual follow-ups grounded in research dimensions and session state.
              </p>
            </div>
            <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)]/50 p-3.5">
              <BarChart3 className="h-4 w-4 text-[var(--text-primary)]" />
              <h2 className="mt-2.5 text-[13px] font-semibold">Verified Synthesis</h2>
              <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                Themes, descriptive stats, and epistemic separation of facts vs hypotheses.
              </p>
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-3">
            <Button
              variant="ai"
              size="md"
              onClick={handleDemoEnter}
              loading={demoLoading}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Open Demo Research Workspace
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
            <Link
              href="/c/student-academic-performance"
              className="text-[13px] font-medium text-[var(--text-secondary)] underline underline-offset-4 hover:text-[var(--text-primary)]"
            >
              Try live public respondent experience
            </Link>
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-6">
            <h2 className="text-[17px] font-semibold tracking-tight">
              Sign in to CCR Forms
            </h2>
            <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
              Use the pre-filled demo credentials or sign in with your researcher account.
            </p>

            <form onSubmit={handleSignIn} className="mt-5 space-y-4">
              <div>
                <Label htmlFor="signin-email">Work email</Label>
                <Input
                  id="signin-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@institution.edu"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <Label htmlFor="signin-password" className="mb-0">
                    Password
                  </Label>
                  <Link
                    href="/auth/reset-password"
                    className="text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    Forgot password?
                  </Link>
                </div>
                <Input
                  id="signin-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </div>
              <Button type="submit" className="w-full" loading={loading}>
                Sign in
              </Button>
            </form>

            <div className="mt-5 border-t border-[var(--border-primary)] pt-4 flex items-center justify-between text-[12px] text-[var(--text-secondary)]">
              <span>New to CCR Forms?</span>
              <Link
                href="/auth/signup"
                className="font-medium text-[var(--text-primary)] hover:underline"
              >
                Create workspace →
              </Link>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
