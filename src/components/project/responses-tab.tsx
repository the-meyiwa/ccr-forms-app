"use client";

import React, { useEffect, useState, useCallback } from "react";
import { Search, Download, Eye, FileText, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form-controls";
import { Badge, EmptyState, Skeleton } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { formatDateTime, formatDuration } from "@/lib/utils";
import type { Submission } from "@/types/domain";

interface SubmissionDetail {
  submission: Submission & { consent_given?: boolean };
  answers: Array<{
    id: string;
    question_id: string;
    question_title: string;
    question_type: string;
    raw_value: string;
  }>;
  messages: Array<{
    id: string;
    role: string;
    content: string;
    is_clarification: boolean;
    created_at: string;
  }>;
  sessionContext: Array<{
    id: string;
    category: string;
    description: string;
    evidence_quote: string;
    provenance_type: string;
    confidence: string;
  }>;
  findings: Array<{
    id: string;
    finding_type: string;
    content: string;
    normalized_category: string;
    evidence_quote: string;
    source_type: string;
    confidence: string;
  }>;
}

export function ResponsesTab({ projectId }: { projectId: string }) {
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [modeFilter, setModeFilter] = useState("all");
  const [selectedDetail, setSelectedDetail] = useState<SubmissionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/submissions`);
      const json = await res.json();
      setSubmissions(json.submissions ?? []);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    load();
  }, [load]);

  async function inspectSubmission(subId: string) {
    setDetailLoading(true);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/submissions?submissionId=${encodeURIComponent(subId)}`
      );
      if (res.ok) {
        setSelectedDetail(await res.json());
      }
    } finally {
      setDetailLoading(false);
    }
  }

  const filtered = submissions.filter((s) => {
    if (modeFilter !== "all" && s.collection_mode !== modeFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        (s.respondent_code ?? "").toLowerCase().includes(q) ||
        (s.summary ?? "").toLowerCase().includes(q) ||
        s.categories.some((c) => c.toLowerCase().includes(q))
      );
    }
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col sm:flex-row flex-1 gap-2">
          <div className="relative flex-1 sm:max-w-md">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search respondent ID, summary, or category..."
              className="pl-8"
            />
          </div>
          <Select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value)}
            className="w-full sm:w-40"
            aria-label="Filter by collection mode"
          >
            <option value="all">All modes</option>
            <option value="form">Form</option>
            <option value="conversational">Conversational</option>
          </Select>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <a href={`/api/projects/${projectId}/submissions?format=csv`} download>
            <Button variant="outline" size="xs">
              <Download className="h-3 w-3" /> CSV
            </Button>
          </a>
          <a href={`/api/projects/${projectId}/submissions?format=xlsx`} download>
            <Button variant="outline" size="xs">
              <Download className="h-3 w-3" /> XLSX
            </Button>
          </a>
          <a href={`/api/projects/${projectId}/submissions?format=json`} download>
            <Button variant="outline" size="xs">
              <Download className="h-3 w-3" /> JSON
            </Button>
          </a>
        </div>
      </div>

      {loading ? (
        <div className="space-y-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-4 w-4" />}
          title="No responses yet"
          description="Publish your project and share the public link to start collecting form or conversational submissions."
        />
      ) : (
        <>
          {/* Mobile Card List */}
          <div className="space-y-2.5 md:hidden">
            {filtered.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => inspectSubmission(s.id)}
                className="w-full text-left rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-3.5 space-y-2 hover:bg-[var(--bg-secondary)]/50 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[13px] font-semibold">
                    {s.respondent_code}
                  </span>
                  <Badge variant={s.collection_mode === "conversational" ? "teal" : "neutral"}>
                    {s.collection_mode === "conversational" ? "Conversational" : "Form"}
                  </Badge>
                </div>
                {s.summary && (
                  <p className="text-[12px] text-[var(--text-secondary)] line-clamp-2">
                    {s.summary}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-[var(--text-muted)]">
                  <span>
                    {formatDateTime(s.submitted_at)} · {formatDuration(s.duration_seconds)}
                  </span>
                  <Badge
                    variant={
                      s.processing_status === "processed"
                        ? "green"
                        : s.processing_status === "failed"
                        ? "red"
                        : "amber"
                    }
                  >
                    {s.processing_status}
                  </Badge>
                </div>
              </button>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]/50 text-[11px] font-medium uppercase tracking-wider text-[var(--text-secondary)]">
                <th className="px-4 py-2.5">Respondent</th>
                <th className="px-4 py-2.5">Submitted</th>
                <th className="px-4 py-2.5">Mode</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Categories</th>
                <th className="px-4 py-2.5">Processing</th>
                <th className="px-4 py-2.5 text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-[13px]">
              {filtered.map((s) => (
                <tr
                  key={s.id}
                  onClick={() => inspectSubmission(s.id)}
                  className="hover:bg-[var(--bg-secondary)]/50 cursor-pointer"
                >
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[12px] font-medium">
                        {s.respondent_code}
                      </span>
                      {s.is_demo && <Badge variant="amber">Sample</Badge>}
                    </div>
                    {s.respondent_name && (
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        {s.respondent_name}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-[12px] text-[var(--text-secondary)]">
                    <div>{formatDateTime(s.submitted_at)}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {formatDuration(s.duration_seconds)}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge variant={s.collection_mode === "conversational" ? "teal" : "neutral"}>
                      {s.collection_mode === "conversational" ? (
                        <>
                          <MessageSquare className="h-3 w-3" /> Conversational
                        </>
                      ) : (
                        <>
                          <FileText className="h-3 w-3" /> Form
                        </>
                      )}
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge variant={s.status === "completed" ? "green" : "amber"}>
                      {s.status}
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {s.categories.slice(0, 3).map((cat) => (
                        <Badge key={cat} variant="neutral">
                          {cat}
                        </Badge>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge
                      variant={
                        s.processing_status === "processed"
                          ? "green"
                          : s.processing_status === "failed"
                          ? "red"
                          : "amber"
                      }
                    >
                      {s.processing_status}
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Button variant="ghost" size="xs">
                      <Eye className="h-3.5 w-3.5" /> Open
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}

      {/* Submission Inspector Modal */}
      <Dialog
        open={Boolean(selectedDetail) || detailLoading}
        onClose={() => setSelectedDetail(null)}
        title={
          selectedDetail
            ? `Submission · ${selectedDetail.submission.respondent_code}`
            : "Loading submission..."
        }
        description={
          selectedDetail
            ? `Original immutable respondent data (${selectedDetail.submission.collection_mode} mode) shown separately from AI-extracted records.`
            : undefined
        }
        maxWidth="max-w-3xl"
      >
        {detailLoading || !selectedDetail ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          <div className="space-y-5">
            {selectedDetail.submission.summary && (
              <div className="rounded-md border border-[#14B8A6]/30 bg-[#14B8A6]/5 p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#0F766E] dark:text-[#2DD4BF]">
                  AI Respondent Summary (Derived — Original Data Below)
                </div>
                <p className="mt-1 text-[13px]">{selectedDetail.submission.summary}</p>
              </div>
            )}

            {/* Original Form Answers */}
            {selectedDetail.answers.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-[13px] font-semibold">Original Form Answers</h3>
                <div className="divide-y divide-[var(--border-subtle)] rounded-md border border-[var(--border-primary)]">
                  {selectedDetail.answers.map((a) => (
                    <div key={a.id} className="p-3">
                      <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                        {a.question_title}
                      </div>
                      <div className="mt-1 text-[13px] text-[var(--text-primary)] whitespace-pre-wrap">
                        {a.raw_value}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Original Transcript */}
            {selectedDetail.messages.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-[13px] font-semibold">Verbatim Interview Transcript</h3>
                <div className="space-y-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)]/30 p-3 max-h-72 overflow-y-auto">
                  {selectedDetail.messages.map((m) => (
                    <div key={m.id} className="text-[13px]">
                      <span className="font-mono text-[11px] font-semibold uppercase text-[var(--text-muted)] mr-2">
                        {m.role === "respondent" ? "Respondent" : "AI"}:
                      </span>
                      <span>{m.content}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Extracted Findings */}
            {selectedDetail.findings.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-[13px] font-semibold">
                  Extracted Findings ({selectedDetail.findings.length})
                </h3>
                <div className="space-y-2">
                  {selectedDetail.findings.map((f) => (
                    <div
                      key={f.id}
                      className="rounded border border-[var(--border-primary)] p-3 text-[12px] space-y-1"
                    >
                      <div className="flex items-center gap-2">
                        <Badge variant="neutral">{f.normalized_category}</Badge>
                        <Badge variant="blue">{f.finding_type}</Badge>
                      </div>
                      <div className="text-[13px] text-[var(--text-primary)]">{f.content}</div>
                      <div className="border-l-2 border-[#14B8A6] pl-2 italic text-[var(--text-secondary)]">
                        &ldquo;{f.evidence_quote}&rdquo;
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Dialog>
    </div>
  );
}
