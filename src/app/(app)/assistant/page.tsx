"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Sparkles,
  Plus,
  Send,
  Trash2,
  Check,
  X,
  ArrowUpRight,
  FolderKanban,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form-controls";
import { Badge } from "@/components/ui/primitives";
import { useToast } from "@/components/providers";
import { cn, formatRelativeTime } from "@/lib/utils";
import type {
  AssistantConversation,
  AssistantMessage,
  Project,
} from "@/types/domain";

const STARTER_PROMPTS = [
  "Create a survey to understand why university students struggle academically.",
  "Design a conversational interview study on customer onboarding friction.",
  "Review my selected project and suggest missing questions.",
  "Summarize the main themes and generate a research report for this project.",
];

/**
 * Isolated composer input so typing keystrokes never re-renders the assistant transcript,
 * history list, draft editors, or Context Inspector.
 * Prompt box and Send button share identical 44px base height and rounded-lg (8px) corner radius.
 */
const AssistantComposer = React.memo(function AssistantComposer({
  sending,
  onSend,
}: {
  sending: boolean;
  onSend: (text: string) => Promise<boolean>;
}) {
  const [input, setInput] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const syncHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    if (!input) {
      el.style.height = "44px";
      return;
    }
    el.style.height = "44px";
    const nextH = Math.min(144, Math.max(44, el.scrollHeight));
    el.style.height = `${nextH}px`;
  }, [input]);

  useEffect(() => {
    syncHeight();
  }, [syncHeight]);

  async function submit() {
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    setInput("");
    const ok = await onSend(trimmed);
    if (!ok) {
      setInput(trimmed);
    }
  }

  return (
    <div className="border-t border-[var(--border-primary)] p-3 pb-safe sm:pb-3 shrink-0">
      <div className="mx-auto flex max-w-2xl items-end gap-2">
        <textarea
          ref={textareaRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          rows={1}
          disabled={sending}
          placeholder="Ask Research Assistant..."
          className={cn(
            "flex-1 min-h-[44px] max-h-[144px] h-[44px] resize-none rounded-lg border border-[var(--border-primary)] bg-[var(--bg-primary)] px-3.5 py-[11px] text-[15px] sm:text-[13.5px] leading-[20px] placeholder:text-[var(--text-muted)] transition-colors duration-[140ms] focus:border-[#14B8A6] focus:outline-none",
            input ? "overflow-y-auto" : "overflow-hidden"
          )}
        />
        <Button
          variant="ai"
          size="lg"
          onClick={submit}
          loading={sending}
          disabled={!input.trim()}
          aria-label="Send message"
          className="h-[44px] w-[44px] sm:w-auto sm:px-4 rounded-lg shrink-0"
        >
          <Send className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
});

export default function ResearchAssistantPage() {
  return (
    <React.Suspense
      fallback={
        <div className="p-6 text-[13px] text-[var(--text-secondary)]">
          Loading Research Assistant...
        </div>
      }
    >
      <ResearchAssistantInner />
    </React.Suspense>
  );
}

function ResearchAssistantInner() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const initialProjectId = searchParams.get("projectId");
  const { toast } = useToast();
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const [aiConfigured, setAiConfigured] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    initialProjectId ?? ""
  );
  const [conversations, setConversations] = useState<AssistantConversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [sending, setSending] = useState(false);
  const [executingMsgId, setExecutingMsgId] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<"chat" | "history" | "context">("chat");

  const { data: projects = [] } = useQuery<Project[]>({
    queryKey: ["projects"],
    queryFn: async () => {
      const res = await fetch("/api/projects");
      if (!res.ok) return [];
      const j = await res.json();
      return (j.projects ?? []) as Project[];
    },
    staleTime: 30_000,
  });

  const { data: contextSnapshot = null } = useQuery<{
    submissions: number;
    themes: number;
    insights: number;
    dimensions: number;
    reports: number;
  } | null>({
    queryKey: ["assistant-context", selectedProjectId],
    enabled: Boolean(selectedProjectId),
    queryFn: async () => {
      const [ins, rep] = await Promise.all([
        fetch(`/api/projects/${selectedProjectId}/insights`).then((r) =>
          r.ok ? r.json() : null
        ),
        fetch(`/api/projects/${selectedProjectId}/reports`).then((r) =>
          r.ok ? r.json() : null
        ),
      ]);
      return {
        submissions: ins?.stats?.totalSubmissions ?? 0,
        themes: Array.isArray(ins?.themes)
          ? ins.themes.filter((t: { is_excluded?: boolean }) => !t.is_excluded).length
          : 0,
        insights: Array.isArray(ins?.insights) ? ins.insights.length : 0,
        dimensions: Array.isArray(ins?.researchCoverage)
          ? ins.researchCoverage.length
          : 0,
        reports: Array.isArray(rep?.reports) ? rep.reports.length : 0,
      };
    },
    staleTime: 30_000,
  });

  // Editable draft state for pending create_project actions
  const [draftEdits, setDraftEdits] = useState<
    Record<
      string,
      {
        title: string;
        collection_mode: "form_only" | "conversational_only" | "both";
        removedQuestions: Set<string>;
      }
    >
  >({});

  const loadConversations = useCallback(async (convId?: string | null) => {
    const qs = convId ? `?conversationId=${encodeURIComponent(convId)}` : "";
    const res = await fetch(`/api/assistant${qs}`);
    if (!res.ok) return;
    const json = await res.json();
    setAiConfigured(Boolean(json.aiConfigured));
    setConversations(json.conversations ?? []);
    if (convId) {
      setMessages(json.messages ?? []);
    }
  }, []);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  async function selectConversation(conv: AssistantConversation) {
    setActiveConvId(conv.id);
    setSelectedProjectId(conv.project_id ?? "");
    setMobileTab("chat");
    await loadConversations(conv.id);
  }

  function startNewConversation() {
    setActiveConvId(null);
    setMessages([]);
    setMobileTab("chat");
  }

  const sendMessage = useCallback(
    async (textInput: string): Promise<boolean> => {
      const text = textInput.trim();
      if (!text || sending) return false;
      setSending(true);

      try {
        const res = await fetch("/api/assistant", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "message",
            conversationId: activeConvId,
            projectId: selectedProjectId || null,
            content: text,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Failed to send");

        setActiveConvId(data.conversationId);
        setMessages((prev) => [...prev, data.userMessage, data.assistantMessage]);
        loadConversations(data.conversationId);
        return true;
      } catch (err) {
        toast({
          title: "Assistant error",
          description: err instanceof Error ? err.message : "Could not reach assistant.",
          variant: "error",
        });
        return false;
      } finally {
        setSending(false);
      }
    },
    [activeConvId, loadConversations, selectedProjectId, sending, toast]
  );

  async function executeProposal(msg: AssistantMessage) {
    if (!msg.proposed_action) return;
    setExecutingMsgId(msg.id);
    try {
      let overridePayload: Record<string, unknown> | undefined;

      if (msg.proposed_action.action_type === "create_project") {
        const bp = msg.proposed_action.payload as {
          title?: string;
          collection_mode?: "form_only" | "conversational_only" | "both";
          sections?: Array<{
            title: string;
            description?: string;
            questions: Array<Record<string, unknown>>;
          }>;
        };
        const edit = draftEdits[msg.id];
        if (edit) {
          const filteredSections = (bp.sections ?? []).map((sec, sIdx) => ({
            ...sec,
            questions: sec.questions.filter(
              (_, qIdx) => !edit.removedQuestions.has(`${sIdx}-${qIdx}`)
            ),
          }));
          overridePayload = {
            title: edit.title,
            collection_mode: edit.collection_mode,
            default_interface:
              edit.collection_mode === "form_only" ? "form" : "conversational",
            sections: filteredSections,
          };
        }
      }

      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "execute_action",
          messageId: msg.id,
          overridePayload,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Action failed");

      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, action_status: "applied" } : m))
      );

      if (msg.proposed_action.action_type === "create_project" && data.projectId) {
        queryClient.invalidateQueries({ queryKey: ["projects"] });
        queryClient.invalidateQueries({ queryKey: ["dashboard"] });
        toast({
          title: "Draft project saved",
          description: `"${data.projectTitle}" is ready in your Form Builder.`,
          variant: "success",
        });
        router.push(`/projects/${data.projectId}?tab=builder`);
      } else if (msg.proposed_action.action_type === "generate_report" && data.projectId) {
        toast({ title: "Research report generated", variant: "success" });
        router.push(`/projects/${data.projectId}?tab=reports`);
      } else {
        toast({ title: "Changes applied to project", variant: "success" });
      }
    } catch (err) {
      toast({
        title: "Execution failed",
        description: err instanceof Error ? err.message : "Could not apply action.",
        variant: "error",
      });
    } finally {
      setExecutingMsgId(null);
    }
  }

  async function dismissProposal(messageId: string) {
    await fetch("/api/assistant", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "dismiss_action", messageId }),
    });
    setMessages((prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, action_status: "dismissed" } : m))
    );
  }

  async function deleteConversation(id: string) {
    await fetch("/api/assistant", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete_conversation", conversationId: id }),
    });
    if (activeConvId === id) {
      setActiveConvId(null);
      setMessages([]);
    }
    loadConversations();
  }

  const activeProject = projects.find((p) => p.id === selectedProjectId) ?? null;
  const latestPendingAction = [...messages]
    .reverse()
    .find((m) => m.proposed_action && m.action_status === "pending");

  return (
    <div className="flex h-[calc(100dvh-3rem)] md:h-screen flex-col lg:flex-row bg-[var(--bg-primary)] overflow-hidden">
      {/* Mobile/Tablet Segmented Switcher (preserves full 3-column layout on desktop) */}
      <div className="flex lg:hidden items-center justify-between gap-2 border-b border-[var(--border-primary)] bg-[var(--bg-sidebar)] px-3 py-2 shrink-0">
        <div className="inline-flex flex-1 rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-0.5">
          {(
            [
              { id: "chat", label: "Chat" },
              { id: "history", label: `History (${conversations.length})` },
              { id: "context", label: "Context" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setMobileTab(t.id)}
              className={cn(
                "flex-1 rounded py-1 text-[12px] font-medium transition-colors duration-[120ms] cursor-pointer",
                mobileTab === t.id
                  ? "bg-[var(--bg-primary)] text-[var(--text-primary)] shadow-2xs"
                  : "text-[var(--text-secondary)]"
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <Button variant="outline" size="xs" onClick={startNewConversation}>
          <Plus className="h-3 w-3" /> New
        </Button>
      </div>

      {/* Left Pane: Conversation History */}
      <aside
        className={cn(
          "w-full flex-col border-b border-[var(--border-primary)] bg-[var(--bg-sidebar)] lg:w-64 lg:border-b-0 lg:border-r lg:flex",
          mobileTab === "history" ? "flex flex-1 min-h-0" : "hidden"
        )}
      >
        <div className="hidden lg:flex items-center justify-between border-b border-[var(--border-primary)] px-3.5 py-3">
          <div className="flex items-center gap-1.5 text-[13px] font-semibold">
            <Sparkles className="h-4 w-4 text-[#14B8A6]" />
            Research Assistant
          </div>
          <Button variant="outline" size="xs" onClick={startNewConversation}>
            <Plus className="h-3 w-3" /> New
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {conversations.length === 0 ? (
            <div className="px-2.5 py-4 text-[12px] text-[var(--text-muted)]">
              No past conversations yet.
            </div>
          ) : (
            conversations.map((c) => (
              <div
                key={c.id}
                className={cn(
                  "group flex items-center justify-between gap-1 rounded-md px-2.5 py-2 text-[12px] cursor-pointer",
                  activeConvId === c.id
                    ? "bg-[var(--bg-hover)] font-medium text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/60"
                )}
                onClick={() => selectConversation(c)}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate">{c.title}</div>
                  <div className="text-[10px] text-[var(--text-muted)]">
                    {formatRelativeTime(c.updated_at)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteConversation(c.id);
                  }}
                  className="opacity-0 group-hover:opacity-100 rounded p-1 text-[var(--text-muted)] hover:text-[#EF4444] cursor-pointer"
                  aria-label="Delete conversation"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Main Center Pane: Chat & Action Previews */}
      <section
        className={cn(
          "flex-1 flex-col min-w-0 min-h-0 lg:flex",
          mobileTab === "chat" ? "flex" : "hidden"
        )}
      >
        {/* Top Context Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-[var(--border-primary)] px-3.5 sm:px-4 py-2.5 shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 min-w-0">
            <span className="whitespace-nowrap text-[12px] text-[var(--text-secondary)]">Project context:</span>
            <Select
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="h-8 w-full sm:w-64 text-[12px]"
              aria-label="Select project context"
            >
              <option value="">Workspace-wide (All projects)</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </Select>
          </div>
          {!aiConfigured && (
            <Badge variant="amber">Local Assistant Mode (Configure GEMINI_API_KEY / OPENAI_API_KEY)</Badge>
          )}
        </div>

        {/* Messages Area */}
        <div className="flex-1 overflow-y-auto px-4 py-5 space-y-4">
          {messages.length === 0 ? (
            <div className="mx-auto max-w-xl py-8 space-y-5">
              <div>
                <h1 className="text-[20px] font-semibold tracking-tight">
                  Collaborate with CCR Research Assistant
                </h1>
                <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                  Generate unbiased forms and conversational frameworks, critique existing questions, inspect themes, or produce structured 13-section reports.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => sendMessage(prompt)}
                    className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-3 text-left text-[12px] text-[var(--text-secondary)] hover:border-[#14B8A6] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-2xl space-y-4">
              {messages.map((m) => {
                const isUser = m.role === "user";
                const proposal = m.proposed_action;
                const bp =
                  proposal?.action_type === "create_project"
                    ? (proposal.payload as {
                        title: string;
                        description: string;
                        collection_mode: "form_only" | "conversational_only" | "both";
                        dimensions?: Array<{ name: string; priority: string }>;
                        sections?: Array<{
                          title: string;
                          questions: Array<{ title: string; type: string; required?: boolean }>;
                        }>;
                      })
                    : null;

                const editState = draftEdits[m.id] ?? {
                  title: bp?.title ?? "",
                  collection_mode: bp?.collection_mode ?? "both",
                  removedQuestions: new Set<string>(),
                };

                return (
                  <div
                    key={m.id}
                    className={cn("flex flex-col", isUser ? "items-end" : "items-start")}
                  >
                    <div className="mb-1 text-[11px] text-[var(--text-muted)]">
                      {isUser ? "You" : "Research Assistant"}
                    </div>
                    <div
                      className={cn(
                        "max-w-[92%] rounded-md px-3.5 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap",
                        isUser
                          ? "bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)]"
                          : "border border-[var(--border-primary)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                      )}
                    >
                      {m.content}
                    </div>

                    {/* Interactive Typed Action Proposal Card */}
                    {proposal && (
                      <div className="mt-2.5 w-full rounded-md border border-[#14B8A6]/40 bg-[var(--bg-elevated)] p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Badge variant="teal">
                              Proposed Action: {proposal.action_type.replace(/_/g, " ")}
                            </Badge>
                            {m.action_status === "applied" && (
                              <Badge variant="green">Applied ✓</Badge>
                            )}
                            {m.action_status === "dismissed" && (
                              <Badge variant="neutral">Dismissed</Badge>
                            )}
                          </div>
                        </div>

                        <div className="text-[13px] font-medium">{proposal.summary}</div>

                        {/* Interactive Draft Editor for Generated Projects */}
                        {bp && m.action_status === "pending" && (
                          <div className="space-y-3 rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)]/40 p-3">
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <div>
                                <div className="text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                                  Draft Title (editable)
                                </div>
                                <Input
                                  value={editState.title}
                                  onChange={(e) =>
                                    setDraftEdits((prev) => ({
                                      ...prev,
                                      [m.id]: { ...editState, title: e.target.value },
                                    }))
                                  }
                                  className="h-8 text-[12px]"
                                />
                              </div>
                              <div>
                                <div className="text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                                  Collection Mode
                                </div>
                                <Select
                                  value={editState.collection_mode}
                                  onChange={(e) =>
                                    setDraftEdits((prev) => ({
                                      ...prev,
                                      [m.id]: {
                                        ...editState,
                                        collection_mode: e.target.value as
                                          | "form_only"
                                          | "conversational_only"
                                          | "both",
                                      },
                                    }))
                                  }
                                  className="h-8 text-[12px]"
                                >
                                  <option value="both">Respondent Choice (Form + AI)</option>
                                  <option value="conversational_only">Conversational Only</option>
                                  <option value="form_only">Traditional Form Only</option>
                                </Select>
                              </div>
                            </div>

                            {bp.dimensions && bp.dimensions.length > 0 && (
                              <div>
                                <div className="text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                                  Research Dimensions ({bp.dimensions.length})
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {bp.dimensions.map((d) => (
                                    <Badge key={d.name} variant="neutral">
                                      {d.name}
                                    </Badge>
                                  ))}
                                </div>
                              </div>
                            )}

                            {bp.sections && (
                              <div className="space-y-1.5">
                                <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                                  Proposed Questions (click × to remove before saving)
                                </div>
                                <div className="max-h-44 overflow-y-auto space-y-1">
                                  {bp.sections.flatMap((sec, sIdx) =>
                                    sec.questions.map((q, qIdx) => {
                                      const key = `${sIdx}-${qIdx}`;
                                      if (editState.removedQuestions.has(key)) return null;
                                      return (
                                        <div
                                          key={key}
                                          className="flex items-center justify-between gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-2.5 py-1.5 text-[12px]"
                                        >
                                          <div className="truncate">
                                            <span className="font-medium">{q.title}</span>
                                            <span className="ml-2 text-[10px] text-[var(--text-muted)]">
                                              [{q.type}]
                                            </span>
                                          </div>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              const nextSet = new Set(editState.removedQuestions);
                                              nextSet.add(key);
                                              setDraftEdits((prev) => ({
                                                ...prev,
                                                [m.id]: {
                                                  ...editState,
                                                  removedQuestions: nextSet,
                                                },
                                              }));
                                            }}
                                            className="text-[var(--text-muted)] hover:text-[#EF4444] cursor-pointer"
                                            title="Remove question from draft"
                                          >
                                            <X className="h-3.5 w-3.5" />
                                          </button>
                                        </div>
                                      );
                                    })
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {m.action_status === "pending" && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <Button
                              variant="ai"
                              size="xs"
                              onClick={() => executeProposal(m)}
                              loading={executingMsgId === m.id}
                            >
                              <Check className="h-3.5 w-3.5" />
                              {proposal.action_type === "create_project"
                                ? "Approve & Save as Draft"
                                : "Confirm & Apply"}
                            </Button>
                            <Button
                              variant="outline"
                              size="xs"
                              onClick={() => sendMessage("Regenerate that draft with a different angle")}
                              disabled={sending}
                            >
                              <RefreshCw className="h-3 w-3" /> Regenerate
                            </Button>
                            <Button
                              variant="ghost"
                              size="xs"
                              onClick={() => dismissProposal(m.id)}
                            >
                              Dismiss
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>
          )}
        </div>

        {/* Chat Input — isolated so keystrokes never re-render the transcript */}
        <AssistantComposer sending={sending} onSend={sendMessage} />
      </section>

      {/* Right Context & Draft Inspector Panel (visible on desktop xl AND mobile "Context" tab) */}
      <aside
        className={cn(
          "flex-col border-l border-[var(--border-primary)] bg-[var(--bg-sidebar)] p-4 space-y-4 overflow-y-auto xl:flex xl:w-72",
          mobileTab === "context" ? "flex flex-1 min-h-0 border-l-0" : "hidden"
        )}
      >
        <div className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Context Inspector
        </div>

        {activeProject ? (
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-3.5 space-y-3 text-[12px]">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
              <FolderKanban className="h-3.5 w-3.5 text-[#14B8A6] shrink-0" />
              <span className="break-words">{activeProject.title}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Badge variant={activeProject.status === "published" ? "green" : "neutral"}>
                {activeProject.status}
              </Badge>
              <Badge variant="teal">
                {activeProject.collection_mode.replace(/_/g, " ")}
              </Badge>
            </div>
            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 px-2.5 py-1.5">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Responses</div>
                <div className="font-mono text-[13px] font-semibold">
                  {contextSnapshot ? contextSnapshot.submissions : activeProject.response_count ?? 0}
                </div>
              </div>
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 px-2.5 py-1.5">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Themes</div>
                <div className="font-mono text-[13px] font-semibold">
                  {contextSnapshot ? contextSnapshot.themes : "—"}
                </div>
              </div>
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 px-2.5 py-1.5">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Findings</div>
                <div className="font-mono text-[13px] font-semibold">
                  {contextSnapshot ? contextSnapshot.insights : "—"}
                </div>
              </div>
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 px-2.5 py-1.5">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Reports</div>
                <div className="font-mono text-[13px] font-semibold">
                  {contextSnapshot ? contextSnapshot.reports : "—"}
                </div>
              </div>
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              Retrieved from active workspace database. The assistant inspects only these verified project records.
            </div>
            <Link
              href={`/projects/${activeProject.id}`}
              className="inline-flex items-center gap-1 font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline"
            >
              Open project workspace <ArrowUpRight className="h-3 w-3" />
            </Link>
          </div>
        ) : (
          <div className="rounded-md border border-dashed border-[var(--border-primary)] p-3.5 text-[12px] text-[var(--text-secondary)]">
            Operating at workspace level ({projects.length} project{projects.length === 1 ? "" : "s"} accessible). Select a specific project to give the assistant access to its submissions, themes, and reports.
          </div>
        )}

        {latestPendingAction && (
          <div className="rounded-md border border-[#14B8A6]/40 bg-[#14B8A6]/5 p-3.5 space-y-1.5 text-[12px]">
            <div className="font-semibold text-[#0F766E] dark:text-[#2DD4BF]">
              Pending confirmation
            </div>
            <p className="text-[var(--text-secondary)]">
              {latestPendingAction.proposed_action?.summary}
            </p>
            <p className="text-[11px] text-[var(--text-muted)]">
              CCR Forms never publishes or mutates projects without your explicit approval.
            </p>
          </div>
        )}
      </aside>
    </div>
  );
}
