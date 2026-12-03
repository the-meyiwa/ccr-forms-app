"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Send,
  CheckCircle2,
  ShieldCheck,
  Sparkles,
  AlertCircle,
  Flag,
  WifiOff,
  PauseCircle,
  PlayCircle,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { Badge } from "@/components/ui/primitives";
import { registerActiveWork } from "@/lib/active-work";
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
  const draftStorageKey = `ccr-conv-draft-${slug}`;
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingMsgKeyRef = useRef<string | null>(null);

  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [respondentCode, setRespondentCode] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [coverage, setCoverage] = useState<Record<string, CoverageLevel>>({});
  const [turnCount, setTurnCount] = useState(0);
  const [status, setStatus] = useState<"intro" | "active" | "interrupted" | "completed">("intro");
  const [consentGiven, setConsentGiven] = useState(!consentRequired);
  const [respondentName, setRespondentName] = useState("");
  const [respondentEmail, setRespondentEmail] = useState("");
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [recovering, setRecovering] = useState(true);
  const [isOnline, setIsOnline] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [finalMsg, setFinalMsg] = useState<string | null>(null);
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);

  // Track active interview so app update prompts never interrupt respondents
  useEffect(() => {
    if (status === "active") {
      return registerActiveWork(`interview:${slug}`);
    }
  }, [status, slug]);

  // Network connectivity detection & safe reconnection status
  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOnline(navigator.onLine);
    const onOnline = () => {
      setIsOnline(true);
      setError(null);
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  // Mobile virtual keyboard awareness via visualViewport so composer & latest message stay visible
  useEffect(() => {
    if (typeof window === "undefined" || !window.visualViewport) return;
    const vv = window.visualViewport;
    const handleResize = () => {
      setViewportHeight(Math.round(vv.height));
      if (document.activeElement === inputRef.current) {
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 60);
      }
    };
    vv.addEventListener("resize", handleResize);
    return () => vv.removeEventListener("resize", handleResize);
  }, []);

  // Restore unsent draft text
  useEffect(() => {
    try {
      const savedDraft = localStorage.getItem(draftStorageKey);
      if (savedDraft) setDraft(savedDraft);
    } catch {
      // ignore
    }
  }, [draftStorageKey]);

  // Persist draft text as respondent types
  useEffect(() => {
    try {
      if (draft.trim()) localStorage.setItem(draftStorageKey, draft);
      else localStorage.removeItem(draftStorageKey);
    } catch {
      // ignore
    }
  }, [draft, draftStorageKey]);

  // Attempt session recovery if respondent refreshed or returned after interruption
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
        setTurnCount(data.respondentTurnCount ?? data.turnCount ?? 0);
        if (data.status === "completed") {
          setStatus("completed");
          setFinalMsg(confirmationMessage);
        } else if (data.status === "interrupted") {
          setStatus("interrupted");
        } else {
          setStatus("active");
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
    if (!isOnline) {
      setError("You appear to be offline. Reconnect to start the interview.");
      return;
    }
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
    if (!isOnline) {
      setError("You are offline. Your response is saved safely — send again once reconnected.");
      return;
    }

    const text = draft.trim();
    // Stable idempotency key per logical message attempt so retries never duplicate turns
    const clientMessageKey =
      pendingMsgKeyRef.current ??
      `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    pendingMsgKeyRef.current = clientMessageKey;

    setDraft("");
    setError(null);
    setLoading(true);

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
          clientMessageKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to send message");

      pendingMsgKeyRef.current = null;
      try {
        localStorage.removeItem(draftStorageKey);
      } catch {
        // ignore
      }

      setMessages((prev) => [
        ...prev.filter((m) => m.id !== tempId),
        data.respondentMessage,
        data.assistantMessage,
      ]);
      setCoverage(data.coverage ?? {});
      setTurnCount(data.respondentTurnCount ?? data.turnCount ?? turnCount + 1);

      if (data.status === "completed") {
        setStatus("completed");
        setFinalMsg(data.confirmationMessage ?? confirmationMessage);
        localStorage.removeItem(storageKey);
      }
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setDraft(text);
      setError(
        err instanceof Error
          ? `${err.message} Your text is preserved — you can retry safely.`
          : "Message failed to send. Your text is preserved — retry when ready."
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleFinishEarly() {
    if (!sessionToken || loading) return;
    setLoading(true);
    setError(null);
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
      localStorage.removeItem(draftStorageKey);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error concluding session.");
    } finally {
      setLoading(false);
    }
  }

  async function handlePauseExit() {
    if (!sessionToken || loading) return;
    setLoading(true);
    setError(null);
    try {
      await fetch(`/api/public/${slug}/conversation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "interrupt", sessionToken }),
      });
      setStatus("interrupted");
    } catch {
      setStatus("interrupted");
    } finally {
      setLoading(false);
    }
  }

  async function handleResume() {
    if (!sessionToken || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/public/${slug}/conversation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resume", sessionToken }),
      });
      if (res.ok) {
        setStatus("active");
      } else {
        setError("Session could not be resumed.");
      }
    } catch {
      setError("Unable to reconnect right now. Please try again.");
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
        className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge variant="teal">
            <Sparkles className="h-3 w-3" /> Conversational AI Interview
          </Badge>
          {!aiConfigured && (
            <Badge variant="amber">Local Adaptive Engine</Badge>
          )}
        </div>

        <div>
          <h1 className="text-[20px] sm:text-[22px] font-semibold tracking-tight">{title}</h1>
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
            {allowAnonymous
              ? "Anonymous identifier generated automatically"
              : "Identity fields optional"}{" "}
            · You may pause or submit at any time.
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
          <label className="flex items-start gap-2.5 text-[13px] text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={consentGiven}
              onChange={(e) => setConsentGiven(e.target.checked)}
              className="mt-1 h-4 w-4 accent-[#14B8A6] shrink-0"
            />
            <span>{consentText}</span>
          </label>
        )}

        {!isOnline && (
          <div className="flex items-center gap-2 rounded border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3 py-2 text-[12px] text-[var(--text-primary)]">
            <WifiOff className="h-4 w-4 text-[#F59E0B] shrink-0" />
            <span>Offline — reconnect to the internet to start this interview.</span>
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 rounded border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-[12px] text-[#EF4444]">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <Button type="submit" variant="ai" loading={loading} disabled={!isOnline} className="w-full sm:w-auto">
          Start conversation
        </Button>
      </form>
    );
  }

  return (
    <div
      className="flex flex-col rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] overflow-hidden"
      style={
        viewportHeight && viewportHeight < 740
          ? { height: `${Math.max(360, viewportHeight - 88)}px` }
          : undefined
      }
    >
      {/* Header & Subtle Progress */}
      <div className="shrink-0 border-b border-[var(--border-primary)] px-3.5 py-3 sm:px-4 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="truncate text-[14px] font-semibold">{title}</span>
              <Badge variant="teal" className="shrink-0">AI Interviewer</Badge>
            </div>
            <div className="text-[11px] text-[var(--text-muted)] truncate">
              {respondentCode ?? ""} · Turn {turnCount} of ~{maxTurns}
              {status === "interrupted" ? " · Paused (not submitted)" : ""}
            </div>
          </div>

          {status === "active" && (
            <div className="flex items-center gap-1 shrink-0">
              <Button
                variant="ghost"
                size="xs"
                onClick={handlePauseExit}
                disabled={loading}
                title="Pause and save progress without marking complete"
              >
                <PauseCircle className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Pause</span>
              </Button>
              {turnCount >= 2 && (
                <Button
                  variant="outline"
                  size="xs"
                  onClick={handleFinishEarly}
                  disabled={loading}
                  title="Finish interview and submit now"
                >
                  <Flag className="h-3 w-3" />
                  <span>Finish</span>
                </Button>
              )}
            </div>
          )}
        </div>

        <div className="h-1 w-full rounded-full bg-[var(--bg-secondary)] overflow-hidden">
          <div
            className="h-full bg-[#14B8A6] transition-[width] duration-[280ms] ease-[cubic-bezier(0.16,1,0.3,1)]"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {!isOnline && (
          <div className="flex items-center gap-1.5 rounded border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-2.5 py-1.5 text-[11px] text-[var(--text-primary)]">
            <WifiOff className="h-3.5 w-3.5 text-[#F59E0B] shrink-0" />
            <span>Connection lost. Your transcript and unsent text are saved locally.</span>
          </div>
        )}
      </div>

      {/* Transcript Stream */}
      <div className="flex-1 min-h-[300px] sm:min-h-[360px] max-h-[62dvh] overflow-y-auto px-3.5 py-4 sm:px-4 sm:py-5 space-y-4">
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
                  "max-w-[88%] sm:max-w-[82%] rounded-md px-3.5 py-2.5 text-[15px] sm:text-[14px] leading-relaxed whitespace-pre-wrap break-words",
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

        {status === "interrupted" && (
          <div className="rounded-md border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--text-primary)]">
              <PauseCircle className="h-4 w-4 text-[#F59E0B]" />
              Session paused — not yet submitted
            </div>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Your previous messages are saved safely on this device ({respondentCode}). You can resume right where you left off or submit what you have shared so far.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="ai" size="sm" onClick={handleResume} loading={loading}>
                <PlayCircle className="h-3.5 w-3.5" /> Resume interview
              </Button>
              {turnCount >= 1 && (
                <Button variant="outline" size="sm" onClick={handleFinishEarly} loading={loading}>
                  <Flag className="h-3.5 w-3.5" /> Submit current answers
                </Button>
              )}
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

      {/* Keyboard-aware Safe-Area Input Composer */}
      {status === "active" && (
        <div className="shrink-0 border-t border-[var(--border-primary)] bg-[var(--bg-primary)] p-3 pb-safe sm:pb-3 space-y-2">
          {error && (
            <div className="flex items-center justify-between gap-2 text-[12px] text-[#EF4444]">
              <div className="flex items-center gap-1.5 min-w-0">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{error}</span>
              </div>
              {draft.trim() && isOnline && (
                <button
                  type="button"
                  onClick={handleSend}
                  className="inline-flex items-center gap-1 shrink-0 font-medium underline cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" /> Retry
                </button>
              )}
            </div>
          )}
          <div className="flex items-end gap-2">
            <textarea
              ref={inputRef}
              value={draft}
              onChange={(e) => {
                const nextVal = e.target.value;
                setDraft(nextVal);
                const el = e.currentTarget;
                if (!nextVal) {
                  el.style.height = "44px";
                  return;
                }
                el.style.height = "44px";
                el.style.height = `${Math.min(144, Math.max(44, el.scrollHeight))}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                  if (inputRef.current) inputRef.current.style.height = "44px";
                }
              }}
              rows={1}
              disabled={loading}
              placeholder="Write your response..."
              className={cn(
                "flex-1 min-h-[44px] max-h-[144px] h-[44px] resize-none rounded-lg border border-[var(--border-primary)] bg-[var(--bg-primary)] px-3.5 py-[11px] text-[15px] sm:text-[14px] leading-[20px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[#14B8A6] focus:outline-none transition-colors duration-[140ms]",
                draft ? "overflow-y-auto" : "overflow-hidden"
              )}
            />
            <Button
              variant="ai"
              size="lg"
              onClick={() => {
                handleSend();
                if (inputRef.current) inputRef.current.style.height = "44px";
              }}
              disabled={loading || !draft.trim() || !isOnline}
              aria-label="Send message"
              className="h-[44px] w-[44px] sm:w-auto sm:px-4 rounded-lg shrink-0"
            >
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
