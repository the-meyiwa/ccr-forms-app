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
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/form-controls";
import { Badge, EmptyState, Skeleton } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/providers";
import { formatDateTime } from "@/lib/utils";
import { buildDocxBytes } from "@/lib/export-ooxml";
import type { ReportSection, ResearchReport } from "@/types/domain";

const CONFIGURABLE_SECTIONS = [
  { key: "executive_summary", label: "Executive Summary" },
  { key: "research_background", label: "Research Background" },
  { key: "objectives", label: "Research Objectives" },
  { key: "methodology", label: "Methodology" },
  { key: "respondent_characteristics", label: "Respondent Characteristics" },
  { key: "descriptive_statistics", label: "Descriptive Statistics" },
  { key: "thematic_analysis", label: "Thematic Analysis" },
  { key: "key_findings", label: "Key Evidence-Linked Findings" },
  { key: "cross_group_comparisons", label: "Cross-Group Comparisons" },
  { key: "contradictions", label: "Contradictions & Tensions" },
  { key: "limitations", label: "Analytical Limitations" },
  { key: "interpretations", label: "AI Interpretations & Hypotheses" },
  { key: "recommendations", label: "Recommendations" },
  { key: "appendices", label: "Appendices & Supporting Evidence" },
] as const;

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

  const [configOpen, setConfigOpen] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<string[]>(
    CONFIGURABLE_SECTIONS.map((s) => s.key)
  );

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

  async function handleGenerate(sectionKeys?: string[]) {
    setGenerating(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/reports`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sectionKeys: sectionKeys ?? selectedKeys }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to generate report");
      toast({
        title: "Research report generated",
        description: `Ready to edit and export (${(sectionKeys ?? selectedKeys).length} sections).`,
        variant: "success",
      });
      setConfigOpen(false);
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

  function triggerDownload(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function downloadDocx() {
    if (!active) return;
    const bytes = buildDocxBytes({
      title: active.title,
      subtitle: `CCR Forms Research Report · Version ${active.version} · Status: ${active.status} · Updated ${formatDateTime(
        active.updated_at
      )}`,
      sections: active.sections,
    });
    const arrayBuf = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength
    ) as ArrayBuffer;
    triggerDownload(
      new Blob([arrayBuf], {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      }),
      `${projectSlug}-report-v${active.version}.docx`
    );
  }

  function downloadJson() {
    if (!active) return;
    const payload = JSON.stringify(
      {
        exported_at: new Date().toISOString(),
        report: active,
      },
      null,
      2
    );
    triggerDownload(
      new Blob([payload], { type: "application/json;charset=utf-8" }),
      `${projectSlug}-report-v${active.version}.json`
    );
  }

  function downloadMarkdown() {
    if (!active) return;
    const md = [
      `# ${active.title}`,
      `_Version ${active.version} · Generated ${formatDateTime(active.created_at)}_`,
      "",
      ...active.sections.flatMap((s) => [`## ${s.title}`, "", s.content, ""]),
    ].join("\n");
    triggerDownload(
      new Blob([md], { type: "text/markdown;charset=utf-8" }),
      `${projectSlug}-report-v${active.version}.md`
    );
  }

  if (loading) return <Skeleton className="h-72 w-full rounded-md" />;

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4">
        <div>
          <h2 className="text-[15px] font-semibold">Research Reports & Dataset Exports</h2>
          <p className="text-[12px] text-[var(--text-secondary)]">
            Configure report sections, edit generated narratives, and export to PDF, DOCX, CSV, XLSX, or JSON.
          </p>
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
              <Download className="h-3 w-3" /> Dataset JSON
            </Button>
          </a>
          <Button variant="outline" size="xs" onClick={() => setConfigOpen(true)}>
            <SlidersHorizontal className="h-3 w-3" /> Configure
          </Button>
          <Button
            variant="ai"
            size="sm"
            onClick={() => handleGenerate()}
            loading={generating}
          >
            <Sparkles className="h-3.5 w-3.5" /> Generate Report
          </Button>
        </div>
      </div>

      {reports.length === 0 ? (
        <EmptyState
          icon={<FileBarChart2 className="h-4 w-4" />}
          title="No reports generated yet"
          description="Configure sections or generate a comprehensive research report directly from your collected responses, themes, contradictions, and statistics."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setConfigOpen(true)}>
                <SlidersHorizontal className="h-3.5 w-3.5" /> Configure Sections
              </Button>
              <Button
                variant="ai"
                size="sm"
                onClick={() => handleGenerate()}
                loading={generating}
              >
                <Sparkles className="h-3.5 w-3.5" /> Generate First Report
              </Button>
            </div>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
          {/* Left: Report Versions */}
          <div className="no-print lg:col-span-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] overflow-hidden">
            <div className="border-b border-[var(--border-primary)] px-3.5 py-2.5 text-[12px] font-semibold">
              Report Versions ({reports.length})
            </div>
            <div className="divide-y divide-[var(--border-subtle)] max-h-60 lg:max-h-none overflow-y-auto">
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
              <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-primary)] px-4 sm:px-5 py-3">
                <div className="flex flex-wrap items-center gap-2">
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
                      <Button variant="outline" size="xs" onClick={() => setEditing(true)}>
                        <Edit3 className="h-3 w-3" /> Edit
                      </Button>
                      <Button variant="outline" size="xs" onClick={handleToggleStatus}>
                        <Check className="h-3 w-3" />{" "}
                        {active.status === "final" ? "Draft" : "Mark Final"}
                      </Button>
                      <Button variant="outline" size="xs" onClick={downloadDocx}>
                        <Download className="h-3 w-3" /> DOCX
                      </Button>
                      <Button variant="outline" size="xs" onClick={downloadJson}>
                        <Download className="h-3 w-3" /> JSON
                      </Button>
                      <Button variant="outline" size="xs" onClick={downloadMarkdown}>
                        <Download className="h-3 w-3" /> MD
                      </Button>
                      <Button variant="primary" size="xs" onClick={() => window.print()}>
                        <Printer className="h-3 w-3" /> PDF
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDelete(active.id)}
                        title="Delete report"
                        aria-label="Delete report"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[var(--text-muted)] hover:text-[#EF4444]" />
                      </Button>
                    </>
                  )}
                </div>
              </div>

              <article className="p-5 sm:p-8 space-y-6">
                <header className="border-b border-[var(--border-primary)] pb-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    CCR Forms Research Report · Version {active.version} · {active.sections.length} Sections
                  </div>
                  {editing ? (
                    <Input
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="mt-2 text-[18px] font-semibold"
                    />
                  ) : (
                    <h1 className="mt-1 text-[20px] sm:text-[22px] font-semibold tracking-tight break-words">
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
                        <p className="text-[14px] leading-relaxed text-[var(--text-secondary)] whitespace-pre-line break-words">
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

      {/* Configurable Report Sections Dialog */}
      <Dialog
        open={configOpen}
        onClose={() => setConfigOpen(false)}
        title="Configure report sections"
        description="Choose which analytical sections to include in the next generated research report."
        maxWidth="max-w-md"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setConfigOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="ai"
              size="sm"
              disabled={selectedKeys.length === 0}
              loading={generating}
              onClick={() => handleGenerate(selectedKeys)}
            >
              <Sparkles className="h-3.5 w-3.5" /> Generate ({selectedKeys.length})
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] pb-1">
            <span>{selectedKeys.length} of {CONFIGURABLE_SECTIONS.length} sections selected</span>
            <button
              type="button"
              className="underline hover:text-[var(--text-primary)] cursor-pointer"
              onClick={() =>
                setSelectedKeys(
                  selectedKeys.length === CONFIGURABLE_SECTIONS.length
                    ? ["executive_summary", "key_findings", "limitations", "recommendations"]
                    : CONFIGURABLE_SECTIONS.map((s) => s.key)
                )
              }
            >
              {selectedKeys.length === CONFIGURABLE_SECTIONS.length
                ? "Minimal summary preset"
                : "Select all"}
            </button>
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {CONFIGURABLE_SECTIONS.map((sec) => {
              const checked = selectedKeys.includes(sec.key);
              return (
                <label
                  key={sec.key}
                  className="flex items-center gap-2.5 rounded border border-[var(--border-primary)] px-3 py-2 text-[12px] cursor-pointer hover:bg-[var(--bg-secondary)]/50"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setSelectedKeys((prev) =>
                        e.target.checked
                          ? [...prev, sec.key]
                          : prev.filter((k) => k !== sec.key)
                      )
                    }
                    className="h-4 w-4 accent-[#14B8A6]"
                  />
                  <span>{sec.label}</span>
                </label>
              );
            })}
          </div>
        </div>
      </Dialog>
    </div>
  );
}
