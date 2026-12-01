"use client";

import React, { useEffect, useState } from "react";
import { MessageSquare, Layers, ShieldAlert } from "lucide-react";
import { Badge, EmptyState, Skeleton } from "@/components/ui/primitives";
import { cn, formatDateTime } from "@/lib/utils";
import type { CoverageLevel, ResearchDimension } from "@/types/domain";

interface ConversationSessionView {
  id: string;
  submission_id: string | null;
  respondent_code: string;
  status: string;
  turn_count: number;
  summary: string | null;
  is_demo: boolean;
  coverage: Record<string, CoverageLevel>;
  started_at: string;
  completed_at: string | null;
  messages: Array<{
    id: string;
    role: string;
    content: string;
    is_clarification: boolean;
    created_at: string;
  }>;
  contextItems: Array<{
    id: string;
    category: string;
    description: string;
    evidence_quote: string;
    provenance_type: string;
    confidence: string;
    dimension_id: string | null;
  }>;
}

const COVERAGE_STYLE: Record<CoverageLevel, { label: string; width: string; color: string }> = {
  not_explored: { label: "Not explored", width: "4%", color: "bg-[var(--border-primary)]" },
  low: { label: "Low", width: "33%", color: "bg-[#F59E0B]" },
  medium: { label: "Medium", width: "66%", color: "bg-[#3B82F6]" },
  high: { label: "High", width: "100%", color: "bg-[#14B8A6]" },
};

export function ConversationsTab({ projectId }: { projectId: string }) {
  const [sessions, setSessions] = useState<ConversationSessionView[]>([]);
  const [dimensions, setDimensions] = useState<ResearchDimension[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/projects/${projectId}/conversations`)
      .then((r) => r.json())
      .then((json) => {
        setDimensions(json.dimensions ?? []);
        const list = (json.conversations ?? []) as ConversationSessionView[];
        setSessions(list);
        if (list.length > 0) setSelectedId(list[0].id);
      })
      .finally(() => setLoading(false));
  }, [projectId]);

  if (loading) {
    return <Skeleton className="h-72 w-full rounded-md" />;
  }

  if (sessions.length === 0) {
    return (
      <EmptyState
        icon={<MessageSquare className="h-4 w-4" />}
        title="No conversational sessions yet"
        description="Enable Conversational Collection or Respondent Choice in Settings to conduct adaptive AI interviews."
      />
    );
  }

  const active = sessions.find((s) => s.id === selectedId) ?? sessions[0];

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
      {/* Left: Session Picker */}
      <div className="lg:col-span-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] overflow-hidden">
        <div className="border-b border-[var(--border-primary)] px-3.5 py-2.5 text-[12px] font-semibold">
          Sessions ({sessions.length})
        </div>
        <div className="divide-y divide-[var(--border-subtle)] max-h-[560px] overflow-y-auto">
          {sessions.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSelectedId(s.id)}
              className={cn(
                "w-full px-3.5 py-3 text-left transition-colors cursor-pointer",
                active.id === s.id
                  ? "bg-[var(--bg-hover)]"
                  : "hover:bg-[var(--bg-secondary)]/60"
              )}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-mono text-[12px] font-semibold">
                  {s.respondent_code}
                </span>
                <Badge variant={s.status === "completed" ? "green" : "amber"}>
                  {s.status}
                </Badge>
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
                {s.turn_count} turns · {formatDateTime(s.started_at)}
              </div>
              {s.is_demo && (
                <div className="mt-1">
                  <Badge variant="amber">Sample</Badge>
                </div>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Center: Verbatim Transcript */}
      <div className="lg:col-span-5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--border-primary)] px-4 py-2.5">
          <div>
            <h2 className="text-[13px] font-semibold">
              Verbatim Transcript · {active.respondent_code}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              Original unmodified conversation record
            </p>
          </div>
          <Badge variant="neutral">{active.messages.length} messages</Badge>
        </div>
        <div className="max-h-[540px] overflow-y-auto p-4 space-y-3">
          {active.messages.map((m) => {
            const isResp = m.role === "respondent";
            return (
              <div
                key={m.id}
                className={cn(
                  "rounded-md border p-3 text-[13px]",
                  isResp
                    ? "border-[var(--border-primary)] bg-[var(--bg-primary)] ml-5"
                    : "border-[var(--border-subtle)] bg-[var(--bg-secondary)]/60 mr-5"
                )}
              >
                <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                  <span className="font-medium">
                    {isResp ? active.respondent_code : "AI Interviewer"}
                  </span>
                  {m.is_clarification && (
                    <span className="text-[#14B8A6]">Clarification probe</span>
                  )}
                </div>
                <div className="whitespace-pre-wrap leading-relaxed">{m.content}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right: Structured Session Context Model + Dimension Coverage */}
      <div className="lg:col-span-4 space-y-4">
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4 space-y-3">
          <div className="flex items-center gap-1.5 text-[13px] font-semibold">
            <Layers className="h-3.5 w-3.5 text-[#14B8A6]" />
            Information Coverage
          </div>
          {dimensions.length === 0 ? (
            <p className="text-[12px] text-[var(--text-muted)]">
              No research dimensions configured for this project.
            </p>
          ) : (
            <div className="space-y-2.5">
              {dimensions.map((d) => {
                const lvl = active.coverage[d.id] ?? "not_explored";
                const meta = COVERAGE_STYLE[lvl] ?? COVERAGE_STYLE.not_explored;
                return (
                  <div key={d.id} className="space-y-1">
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="truncate font-medium">{d.name}</span>
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        {meta.label}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[var(--bg-secondary)] overflow-hidden">
                      <div
                        className={cn("h-full rounded-full", meta.color)}
                        style={{ width: meta.width }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold">Structured Session Context</h3>
            <Badge variant="neutral">{active.contextItems.length} items</Badge>
          </div>
          <p className="text-[11px] text-[var(--text-muted)]">
            Provenance distinguishes explicit respondent statements from exploratory AI interpretations.
          </p>

          {active.contextItems.length === 0 ? (
            <div className="text-[12px] text-[var(--text-muted)]">
              No context items captured in this session yet.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[340px] overflow-y-auto">
              {active.contextItems.map((c) => {
                const isInterp = c.provenance_type === "potential_interpretation";
                return (
                  <div
                    key={c.id}
                    className="rounded border border-[var(--border-primary)] p-2.5 space-y-1.5 text-[12px]"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={isInterp ? "amber" : "teal"}>
                        {isInterp && <ShieldAlert className="h-2.5 w-2.5" />}
                        {c.provenance_type.replace(/_/g, " ")}
                      </Badge>
                      <Badge variant="neutral">{c.category.replace(/_/g, " ")}</Badge>
                    </div>
                    <div className="text-[var(--text-primary)]">{c.description}</div>
                    {c.evidence_quote && (
                      <div className="border-l-2 border-[var(--border-primary)] pl-2 text-[11px] italic text-[var(--text-secondary)]">
                        &ldquo;{c.evidence_quote}&rdquo;
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
