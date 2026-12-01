"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Send,
  CheckCircle2,
  ShieldCheck,
  Sparkles,
  AlertCircle,
  Flag,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { Badge } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import type { CoverageLevel } from "@/types/domain";

interface ChatMsg {
  id: string;
  role: "assistant" | "respondent" | "system";
  content: string;
  is_clarification?: boolean;
  created_at: string;
}

interface ConversationalRunnerProps {
  slug: string;
  title: string;
  description: string;
  consentRequired: boolean;
  consentText: string;
  aiDisclosureText: string;
  allowAnonymous: boolean;
  confirmationMessage: string;
  maxTurns: number;
  dimensions: Array<{ id: string; name: string; priority: string }>;
  aiConfigured: boolean;
  accessCode?: string;
}

export function ConversationalRunner({
  slug,
  title,
  description,
  consentRequired,
  consentText,
  aiDisclosureText,
  allowAnonymous,
  confirmationMessage,
  maxTurns,
  dimensions,
  aiConfigured,
  accessCode,
}: ConversationalRunnerProps) {
  const storageKey = `ccr-conv-session-${slug}`;
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [respondentCode, setRespondentCode] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [coverage, setCoverage] = useState<Record<string, CoverageLevel>>({});
  const [turnCount, setTurnCount] = useState(0);
  const [status, setStatus] = useState<"intro" | "active" | "completed">("intro");
  const [consentGiven, setConsentGiven] = useState(!consentRequired);
  const [respondentName, setRespondentName] = useState("");
  const [respondentEmail, setRespondentEmail] = useState("");
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [recovering, setRecovering] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [finalMsg, setFinalMsg] = useState<string | null>(null);

  // Attempt session recovery if respondent refreshed mid-conversation
  useEffect(() => {
    const saved =
      typeof window !== "undefined" ? localStorage.getItem(storageKey) : null;
    if (!saved) {
      setRecovering(false);
      return;
    }
    fetch(
      `/api/public/${slug}/conversation?sessionToken=${encodeURIComponent(saved)}`
    )
      .then(async (res) => {
        if (!res.ok) {
          localStorage.removeItem(storageKey);
          return;
        }
        const data = await res.json();
        setSessionToken(data.sessionToken);
        setRespondentCode(data.respondentCode);
        setMessages(data.messages ?? []);
        setCoverage(data.coverage ?? {});
        setTurnCount(data.turnCount ?? 0);
        setStatus(data.status === "completed" ? "completed" : "active");
        if (data.status === "completed") {
          setFinalMsg(confirmationMessage);
        }
      })
      .catch(() => {})
      .finally(() => setRecovering(false));
  }, [slug, storageKey, confirmationMessage]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function handleStart(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (consentRequired && !consentGiven) {
      setError("Please confirm consent to begin.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`/api/public/${slug}/conversation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start",
          consentGiven,
          respondentName: respondentName.trim() || undefined,
          respondentEmail: respondentEmail.trim() || undefined,
          accessCode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Unable to start conversation");
      localStorage.setItem(storageKey, data.sessionToken);
      setSessionToken(data.sessionToken);
      setRespondentCode(data.respondentCode);
      setMessages(data.messages ?? []);
      setCoverage(data.coverage ?? {});
      setTurnCount(0);
      setStatus("active");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start interview.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSend() {
    if (!sessionToken || !draft.trim() || loading || status !== "active") return;
    const text = draft.trim();
    setDraft("");
    setError(null);
    setLoading(true);

    // Optimistically display respondent message
    const tempId = `temp-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      {
        id: tempId,
        role: "respondent",
        content: text,
        created_at: new Date().toISOString(),
      },
    ]);

    try {
      const res = await fetch(`/api/public/${slug}/conversation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "message",
          sessionToken,
          content: text,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to send message");

      setMessages((prev) => [
        ...prev.filter((m) => m.id !== tempId),
        data.respondentMessage,
        data.assistantMessage,
      ]);
      setCoverage(data.coverage ?? {});
      setTurnCount(data.turnCount ?? turnCount + 1);

      if (data.status === "completed") {
        setStatus("completed");
        setFinalMsg(data.confirmationMessage ?? confirmationMessage);
        localStorage.removeItem(storageKey);
      }
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setDraft(text);
      setError(err instanceof Error ? err.message : "Message failed to send.");
    } finally {
      setLoading(false);
    }
  }

  async function handleFinishEarly() {
    if (!sessionToken || loading) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/public/${slug}/conversation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "conclude", sessionToken }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not conclude");
      setStatus("completed");
      setFinalMsg(data.confirmationMessage ?? confirmationMessage);
      localStorage.removeItem(storageKey);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error concluding session.");
    } finally {
      setLoading(false);
    }
  }

  const exploredCount = Object.values(coverage).filter(
    (v) => v !== "not_explored"
  ).length;
  const progressPct =
    status === "completed"
      ? 100
      : Math.min(
          95,
          Math.max(
            Math.round((turnCount / Math.max(1, maxTurns)) * 100),
            dimensions.length > 0
              ? Math.round((exploredCount / dimensions.length) * 100)
              : 0
          )
        );

  if (recovering) {
    return (
      <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-8 text-center text-[13px] text-[var(--text-secondary)]">
        Checking for an active interview session...
      </div>
    );
  }

  if (status === "intro") {
    return (
      <form
        onSubmit={handleStart}
        className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge variant="teal">
            <Sparkles className="h-3 w-3" /> Conversational AI Interview
          </Badge>
          {!aiConfigured && (
            <Badge variant="amber">Demo Adaptive Engine (No LLM Key)</Badge>
          )}
        </div>

        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
          {description && (
            <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
              {description}
            </p>
          )}
        </div>

        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)]/60 p-4 space-y-2 text-[12px] text-[var(--text-secondary)]">
          <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
            <ShieldCheck className="h-4 w-4 text-[#14B8A6]" />
            AI Transparency & Privacy Notice
          </div>
          <p>{aiDisclosureText}</p>
          <p className="text-[11px] text-[var(--text-muted)]">
            Typical length: 3–{maxTurns} conversational turns ·{" "}
            {allowAnonymous ? "Anonymous identifier generated automatically" : "Identity fields optional"}
          </p>
        </div>

        {!allowAnonymous && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
                Your name
              </label>
              <Input
                value={respondentName}
                onChange={(e) => setRespondentName(e.target.value)}
                placeholder="Optional"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
                Email
              </label>
              <Input
                type="email"
                value={respondentEmail}
                onChange={(e) => setRespondentEmail(e.target.value)}
                placeholder="name@example.com"
              />
            </div>
          </div>
        )}

        {consentRequired && (
          <label className="flex items-start gap-2.5 text-[12px] text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={consentGiven}
              onChange={(e) => setConsentGiven(e.target.checked)}
              className="mt-0.5 accent-[#14B8A6]"
            />
            <span>{consentText}</span>
          </label>
        )}

        {error && (
          <div className="flex items-center gap-2 rounded border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-[12px] text-[#EF4444]">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <Button type="submit" variant="ai" loading={loading} className="w-full sm:w-auto">
          Start conversation
        </Button>
      </form>
    );
  }

  return (
    <div className="flex flex-col rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] overflow-hidden">
      {/* Header & Subtle Progress */}
      <div className="border-b border-[var(--border-primary)] px-4 py-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-[14px] font-semibold">{title}</span>
              <Badge variant="teal">AI Interviewer</Badge>
              {!aiConfigured && <Badge variant="amber">Demo AI</Badge>}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              Session {respondentCode ?? ""} · Turn {turnCount} of up to {maxTurns}
            </div>
          </div>
          {status === "active" && turnCount >= 2 && (
            <Button
              variant="outline"
              size="xs"
              onClick={handleFinishEarly}
              disabled={loading}
              title="Finish interview and submit now"
            >
              <Flag className="h-3 w-3" /> Finish & Submit
            </Button>
          )}
        </div>
        <div className="h-1 w-full rounded-full bg-[var(--bg-secondary)] overflow-hidden">
          <div
            className="h-full bg-[#14B8A6] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Transcript Stream */}
      <div className="min-h-[340px] max-h-[58vh] overflow-y-auto px-4 py-5 space-y-4">
        {messages.map((m) => {
          const isResp = m.role === "respondent";
          return (
            <div
              key={m.id}
              className={cn("flex flex-col", isResp ? "items-end" : "items-start")}
            >
              <div className="mb-1 flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <span>{isResp ? "You" : "AI Interviewer"}</span>
                {!isResp && m.is_clarification && (
                  <span className="text-[#14B8A6]">· Follow-up</span>
                )}
              </div>
              <div
                className={cn(
                  "max-w-[85%] rounded-md px-3.5 py-2.5 text-[14px] leading-relaxed whitespace-pre-wrap",
                  isResp
                    ? "bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)]"
                    : "border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[var(--text-primary)]"
                )}
              >
                {m.content}
              </div>
            </div>
          );
        })}

        {loading && (
          <div className="flex flex-col items-start">
            <div className="mb-1 text-[11px] text-[var(--text-muted)]">AI Interviewer</div>
            <div className="flex items-center gap-1.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3.5 py-2.5 text-[13px] text-[var(--text-secondary)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#14B8A6] animate-pulse" />
              <span className="h-1.5 w-1.5 rounded-full bg-[#14B8A6] animate-pulse [animation-delay:150ms]" />
              <span className="h-1.5 w-1.5 rounded-full bg-[#14B8A6] animate-pulse [animation-delay:300ms]" />
            </div>
          </div>
        )}

        {status === "completed" && (
          <div className="rounded-md border border-[#22C55E]/30 bg-[#22C55E]/10 p-4 space-y-2">
            <div className="flex items-center gap-2 text-[14px] font-semibold text-[#15803D] dark:text-[#4ADE80]">
              <CheckCircle2 className="h-4 w-4" />
              Interview complete
            </div>
            <p className="text-[13px] text-[var(--text-primary)]">
              {finalMsg ?? confirmationMessage}
            </p>
            {respondentCode && (
              <div className="font-mono text-[11px] text-[var(--text-secondary)]">
                Reference ID: {respondentCode}
              </div>
            )}
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Input Area */}
      {status === "active" && (
        <div className="border-t border-[var(--border-primary)] bg-[var(--bg-primary)] p-3 space-y-2">
          {error && (
            <div className="flex items-center gap-1.5 text-[12px] text-[#EF4444]">
              <AlertCircle className="h-3.5 w-3.5" />
              <span>{error}</span>
            </div>
          )}
          <div className="flex items-end gap-2">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              rows={2}
              disabled={loading}
              placeholder="Write your response... (Enter to send, Shift+Enter for new line)"
              className="flex-1 resize-none rounded-md border border-[var(--border-primary)] bg-[var(--bg-primary)] px-3 py-2 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[#14B8A6] focus:outline-none"
            />
            <Button
              variant="ai"
              size="md"
              onClick={handleSend}
              disabled={loading || !draft.trim()}
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
