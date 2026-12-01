"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  FileBarChart2,
  Sparkles,
  Printer,
  Download,
  Save,
  Trash2,
  Edit3,
  Check,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/form-controls";
import { Badge, EmptyState, Skeleton } from "@/components/ui/primitives";
import { useToast } from "@/components/providers";
import { formatDateTime } from "@/lib/utils";
import type { ReportSection, ResearchReport } from "@/types/domain";

export function ReportsTab({
  projectId,
  projectSlug,
}: {
  projectId: string;
  projectSlug: string;
}) {
  const { toast } = useToast();
  const [reports, setReports] = useState<ResearchReport[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [editTitle, setEditTitle] = useState("");
  const [editSections, setEditSections] = useState<ReportSection[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/reports`);
      const json = await res.json();
      const list = (json.reports ?? []) as ResearchReport[];
      setReports(list);
      if (list.length > 0 && !activeId) {
        setActiveId(list[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [projectId, activeId]);

  useEffect(() => {
    load();
  }, [load]);

  const active = reports.find((r) => r.id === activeId) ?? reports[0] ?? null;

  useEffect(() => {
    if (active) {
      setEditTitle(active.title);
      setEditSections(active.sections);
    }
  }, [active]);

  async function handleGenerate() {
    setGenerating(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/reports`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to generate report");
      toast({
        title: "Research report generated",
        description: "All 13 structured sections are ready to review and export.",
        variant: "success",
      });
      setActiveId(json.reportId);
      setEditing(false);
      await load();
    } catch (err) {
      toast({
        title: "Generation failed",
        description: err instanceof Error ? err.message : "Try again",
        variant: "error",
      });
    } finally {
      setGenerating(false);
    }
  }

  async function handleSaveEdit() {
    if (!active) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/reports`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportId: active.id,
          title: editTitle,
          sections: editSections,
        }),
      });
      if (!res.ok) throw new Error();
      toast({ title: "Report saved", variant: "success" });
      setEditing(false);
      load();
    } catch {
      toast({ title: "Could not save edits", variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleStatus() {
    if (!active) return;
    const next = active.status === "final" ? "draft" : "final";
    const res = await fetch(`/api/projects/${projectId}/reports`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reportId: active.id, status: next }),
    });
    if (res.ok) {
      toast({ title: `Report marked as ${next}`, variant: "success" });
      load();
    }
  }

  async function handleDelete(reportId: string) {
    if (!window.confirm("Delete this research report version?")) return;
    const res = await fetch(
      `/api/projects/${projectId}/reports?reportId=${encodeURIComponent(reportId)}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      toast({ title: "Report deleted", variant: "success" });
      setActiveId(null);
      load();
    }
  }

  function downloadMarkdown() {
    if (!active) return;
    const md = [
      `# ${active.title}`,
      `_Version ${active.version} · Generated ${formatDateTime(active.created_at)}_`,
      "",
      ...active.sections.flatMap((s) => [`## ${s.title}`, "", s.content, ""]),
    ].join("\n");
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${projectSlug}-report-v${active.version}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading) return <Skeleton className="h-72 w-full rounded-md" />;

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4">
        <div>
          <h2 className="text-[15px] font-semibold">Research Reports</h2>
          <p className="text-[12px] text-[var(--text-secondary)]">
            Generate, edit, and export structured 13-section synthesis reports with linked evidence.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={`/api/projects/${projectId}/submissions?format=csv`} download>
            <Button variant="outline" size="sm">
              <Download className="h-3.5 w-3.5" /> CSV Dataset
            </Button>
          </a>
          <Button variant="ai" size="sm" onClick={handleGenerate} loading={generating}>
            <Sparkles className="h-3.5 w-3.5" /> Generate Report
          </Button>
        </div>
      </div>

      {reports.length === 0 ? (
        <EmptyState
          icon={<FileBarChart2 className="h-4 w-4" />}
          title="No reports generated yet"
          description="Generate a comprehensive 13-section research report directly from your collected responses, themes, and statistics."
          action={
            <Button variant="ai" size="sm" onClick={handleGenerate} loading={generating}>
              <Sparkles className="h-3.5 w-3.5" /> Generate First Report
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
          {/* Left: Report Versions */}
          <div className="no-print lg:col-span-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] overflow-hidden">
            <div className="border-b border-[var(--border-primary)] px-3.5 py-2.5 text-[12px] font-semibold">
              Report Versions ({reports.length})
            </div>
            <div className="divide-y divide-[var(--border-subtle)]">
              {reports.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    setActiveId(r.id);
                    setEditing(false);
                  }}
                  className={`w-full px-3.5 py-3 text-left transition-colors cursor-pointer ${
                    active?.id === r.id
                      ? "bg-[var(--bg-hover)]"
                      : "hover:bg-[var(--bg-secondary)]/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[12px] font-semibold">Version {r.version}</span>
                    <Badge variant={r.status === "final" ? "green" : "neutral"}>
                      {r.status}
                    </Badge>
                  </div>
                  <div className="mt-1 truncate text-[12px] text-[var(--text-secondary)]">
                    {r.title}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                    {formatDateTime(r.updated_at)}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Main Printable / Editable Report Document */}
          {active && (
            <div className="lg:col-span-9 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
              <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-primary)] px-5 py-3">
                <div className="flex items-center gap-2">
                  <Badge variant={active.status === "final" ? "green" : "amber"}>
                    {active.status}
                  </Badge>
                  <Badge variant="neutral">v{active.version}</Badge>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    Updated {formatDateTime(active.updated_at)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {editing ? (
                    <>
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => {
                          setEditing(false);
                          setEditTitle(active.title);
                          setEditSections(active.sections);
                        }}
                      >
                        Cancel
                      </Button>
                      <Button size="xs" onClick={handleSaveEdit} loading={saving}>
                        <Save className="h-3 w-3" /> Save
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => setEditing(true)}
                      >
                        <Edit3 className="h-3 w-3" /> Edit
                      </Button>
                      <Button variant="outline" size="xs" onClick={handleToggleStatus}>
                        <Check className="h-3 w-3" />{" "}
                        {active.status === "final" ? "Revert to Draft" : "Mark Final"}
                      </Button>
                      <Button variant="outline" size="xs" onClick={downloadMarkdown}>
                        <Download className="h-3 w-3" /> Markdown
                      </Button>
                      <Button
                        variant="primary"
                        size="xs"
                        onClick={() => window.print()}
                      >
                        <Printer className="h-3 w-3" /> Print / Save PDF
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDelete(active.id)}
                        title="Delete report"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[var(--text-muted)] hover:text-[#EF4444]" />
                      </Button>
                    </>
                  )}
                </div>
              </div>

              <article className="p-6 sm:p-8 space-y-6">
                <header className="border-b border-[var(--border-primary)] pb-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    CCR Forms Research Report · Version {active.version}
                  </div>
                  {editing ? (
                    <Input
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="mt-2 text-[18px] font-semibold"
                    />
                  ) : (
                    <h1 className="mt-1 text-[22px] font-semibold tracking-tight">
                      {active.title}
                    </h1>
                  )}
                </header>

                <div className="space-y-5">
                  {(editing ? editSections : active.sections).map((sec, idx) => (
                    <section key={sec.key} className="print-break-inside-avoid space-y-1.5">
                      <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                        {sec.title}
                      </h2>
                      {editing ? (
                        <Textarea
                          value={sec.content}
                          onChange={(e) =>
                            setEditSections((prev) =>
                              prev.map((x, i) =>
                                i === idx ? { ...x, content: e.target.value } : x
                              )
                            )
                          }
                          className="min-h-[96px] font-normal"
                        />
                      ) : (
                        <p className="text-[14px] leading-relaxed text-[var(--text-secondary)] whitespace-pre-line">
                          {sec.content}
                        </p>
                      )}
                    </section>
                  ))}
                </div>
              </article>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
