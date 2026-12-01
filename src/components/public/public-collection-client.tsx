"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import {
  FileText,
  MessageSquare,
  Sun,
  Moon,
  Lock,
  AlertTriangle,
  ArrowLeft,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form-controls";
import { Badge, Skeleton } from "@/components/ui/primitives";
import { useTheme } from "@/components/providers";
import { TraditionalFormRunner } from "./traditional-form-runner";
import { ConversationalRunner } from "./conversational-runner";
import type {
  CollectionMode,
  ConditionalRule,
  DefaultInterface,
  FormSection,
  Question,
} from "@/types/domain";

interface PublicPayload {
  requiresAccessCode: boolean;
  aiConfigured?: boolean;
  project: {
    id: string;
    title: string;
    description: string;
    slug: string;
    collection_mode?: CollectionMode;
    default_interface?: DefaultInterface;
    cover_image_url?: string | null;
  };
  settings?: {
    confirmation_message: string;
    consent_required: boolean;
    consent_text: string;
    ai_disclosure_text: string;
    allow_anonymous: boolean;
    target_respondent_group: string;
    max_turns: number;
  };
  dimensions?: Array<{ id: string; name: string; priority: string }>;
  sections?: FormSection[];
  questions?: Question[];
  conditionalRules?: ConditionalRule[];
}

export function PublicCollectionClient({
  slug,
  embedded = false,
}: {
  slug: string;
  embedded?: boolean;
}) {
  const { theme, toggleTheme } = useTheme();
  const modeStorageKey = `ccr-chosen-mode-${slug}`;

  const [data, setData] = useState<PublicPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorState, setErrorState] = useState<{
    message: string;
    requiresAuth?: boolean;
  } | null>(null);
  const [accessCode, setAccessCode] = useState("");
  const [submittedCode, setSubmittedCode] = useState("");
  const [selectedMode, setSelectedMode] = useState<DefaultInterface | null>(null);

  const fetchPublic = useCallback(
    async (code?: string) => {
      setLoading(true);
      setErrorState(null);
      try {
        const qs = code ? `?code=${encodeURIComponent(code)}` : "";
        const res = await fetch(`/api/public/${slug}${qs}`);
        const json = await res.json();
        if (!res.ok) {
          setErrorState({
            message: json.error ?? "This collection link is unavailable.",
            requiresAuth: json.requiresAuth,
          });
          setData(null);
          return;
        }
        setData(json);
        if (!json.requiresAccessCode) {
          const mode = json.project.collection_mode as CollectionMode;
          if (mode === "form_only") {
            setSelectedMode("form");
          } else if (mode === "conversational_only") {
            setSelectedMode("conversational");
          } else {
            const remembered = sessionStorage.getItem(
              modeStorageKey
            ) as DefaultInterface | null;
            if (remembered === "form" || remembered === "conversational") {
              setSelectedMode(remembered);
            }
          }
        }
      } catch {
        setErrorState({ message: "Unable to connect to CCR Forms." });
      } finally {
        setLoading(false);
      }
    },
    [slug, modeStorageKey]
  );

  useEffect(() => {
    fetchPublic();
  }, [fetchPublic]);

  function chooseMode(mode: DefaultInterface) {
    setSelectedMode(mode);
    try {
      sessionStorage.setItem(modeStorageKey, mode);
    } catch {
      // ignore
    }
  }

  function clearModeChoice() {
    setSelectedMode(null);
    try {
      sessionStorage.removeItem(modeStorageKey);
    } catch {
      // ignore
    }
  }

  return (
    <div
      className={
        embedded
          ? "min-h-full bg-[var(--bg-primary)] text-[var(--text-primary)] p-3 sm:p-4"
          : "min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] flex flex-col"
      }
    >
      {!embedded && (
        <header className="border-b border-[var(--border-primary)]">
          <div className="mx-auto flex h-12 max-w-2xl items-center justify-between px-4">
            <div className="flex items-center gap-2">
              <div className="flex h-5 w-5 items-center justify-center rounded bg-[var(--btn-primary-bg)] text-[9px] font-bold text-[var(--btn-primary-fg)]">
                CCR
              </div>
              <span className="text-[12px] font-semibold">CCR Forms</span>
            </div>
            <div className="flex items-center gap-2">
              {data?.project.collection_mode === "both" && selectedMode && (
                <button
                  type="button"
                  onClick={clearModeChoice}
                  className="inline-flex items-center gap-1 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <ArrowLeft className="h-3 w-3" /> Change mode
                </button>
              )}
              <button
                type="button"
                onClick={toggleTheme}
                className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                aria-label="Toggle theme"
              >
                {theme === "dark" ? (
                  <Sun className="h-3.5 w-3.5" />
                ) : (
                  <Moon className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>
        </header>
      )}

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8">
        {loading ? (
          <div className="space-y-4">
            <Skeleton className="h-28 w-full rounded-md" />
            <Skeleton className="h-44 w-full rounded-md" />
          </div>
        ) : errorState ? (
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-8 text-center space-y-3">
            <AlertTriangle className="mx-auto h-6 w-6 text-[#F59E0B]" />
            <h1 className="text-[17px] font-semibold">Collection unavailable</h1>
            <p className="text-[13px] text-[var(--text-secondary)]">
              {errorState.message}
            </p>
            {errorState.requiresAuth && (
              <Link href="/">
                <Button size="sm">Sign in to participate</Button>
              </Link>
            )}
          </div>
        ) : data?.requiresAccessCode ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setSubmittedCode(accessCode);
              fetchPublic(accessCode);
            }}
            className="mx-auto max-w-md rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-6 space-y-4"
          >
            <div className="flex items-center gap-2 text-[15px] font-semibold">
              <Lock className="h-4 w-4 text-[var(--text-secondary)]" />
              Access code required
            </div>
            <p className="text-[13px] text-[var(--text-secondary)]">
              Enter the access code provided by the researcher for &ldquo;{data.project.title}&rdquo;.
            </p>
            <div>
              <Label htmlFor="pub-code">Access code</Label>
              <Input
                id="pub-code"
                required
                value={accessCode}
                onChange={(e) => setAccessCode(e.target.value)}
                placeholder="Enter access code"
              />
            </div>
            <Button type="submit" className="w-full">
              Continue
            </Button>
          </form>
        ) : data && data.project.collection_mode === "both" && !selectedMode ? (
          /* Respondent Choice Mode Selection Screen */
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-6 sm:p-8 space-y-6">
            <div>
              <Badge variant="teal">Respondent Choice Enabled</Badge>
              <h1 className="mt-3 text-[24px] font-semibold tracking-tight">
                {data.project.title}
              </h1>
              {data.project.description && (
                <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
                  {data.project.description}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <div className="text-[13px] font-medium">
                Choose how you prefer to share your response:
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => chooseMode("conversational")}
                  className="flex flex-col justify-between rounded-md border border-[var(--border-primary)] bg-[var(--bg-primary)] p-4 text-left transition-colors hover:border-[#14B8A6] cursor-pointer"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <MessageSquare className="h-4 w-4 text-[#14B8A6]" />
                      {data.project.default_interface === "conversational" && (
                        <Badge variant="teal">Recommended</Badge>
                      )}
                    </div>
                    <h2 className="mt-3 text-[15px] font-semibold">
                      Conversational Interview
                    </h2>
                    <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                      Speak naturally with an adaptive AI interviewer that asks relevant follow-up questions in 3–5 minutes.
                    </p>
                  </div>
                  <div className="mt-4 text-[12px] font-medium text-[#0F766E] dark:text-[#2DD4BF]">
                    Start conversation →
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => chooseMode("form")}
                  className="flex flex-col justify-between rounded-md border border-[var(--border-primary)] bg-[var(--bg-primary)] p-4 text-left transition-colors hover:border-[var(--text-primary)] cursor-pointer"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <FileText className="h-4 w-4 text-[var(--text-primary)]" />
                      {data.project.default_interface === "form" && (
                        <Badge variant="neutral">Default</Badge>
                      )}
                    </div>
                    <h2 className="mt-3 text-[15px] font-semibold">
                      Traditional Form
                    </h2>
                    <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                      Answer a structured set of questions at your own pace with full visibility of every field.
                    </p>
                  </div>
                  <div className="mt-4 text-[12px] font-medium text-[var(--text-primary)]">
                    Open standard form →
                  </div>
                </button>
              </div>
            </div>
          </div>
        ) : data && selectedMode === "conversational" && data.settings ? (
          <ConversationalRunner
            slug={slug}
            title={data.project.title}
            description={data.project.description}
            consentRequired={data.settings.consent_required}
            consentText={data.settings.consent_text}
            aiDisclosureText={data.settings.ai_disclosure_text}
            allowAnonymous={data.settings.allow_anonymous}
            confirmationMessage={data.settings.confirmation_message}
            maxTurns={data.settings.max_turns}
            dimensions={data.dimensions ?? []}
            aiConfigured={Boolean(data.aiConfigured)}
            accessCode={submittedCode || undefined}
          />
        ) : data && data.settings ? (
          <TraditionalFormRunner
            projectId={data.project.id}
            slug={slug}
            title={data.project.title}
            description={data.project.description}
            coverImageUrl={data.project.cover_image_url}
            sections={data.sections ?? []}
            questions={data.questions ?? []}
            conditionalRules={data.conditionalRules ?? []}
            consentRequired={data.settings.consent_required}
            consentText={data.settings.consent_text}
            allowAnonymous={data.settings.allow_anonymous}
            confirmationMessage={data.settings.confirmation_message}
            accessCode={submittedCode || undefined}
          />
        ) : null}
      </main>
    </div>
  );
}
