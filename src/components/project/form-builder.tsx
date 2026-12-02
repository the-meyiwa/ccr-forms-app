"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Plus,
  Trash2,
  Copy,
  GripVertical,
  Eye,
  Undo2,
  Redo2,
  Check,
  Loader2,
  Sparkles,
  GitBranch,
  Layers,
  Upload,
  ArrowUp,
  ArrowDown,
  FileText,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea, Select, Label, Switch } from "@/components/ui/form-controls";
import { Badge } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/providers";
import { registerActiveWork } from "@/lib/active-work";
import { TraditionalFormRunner } from "@/components/public/traditional-form-runner";
import { cn } from "@/lib/utils";
import type { FullProjectData } from "@/lib/db/projects";
import type {
  ConditionalAction,
  ConditionalOperator,
  ConditionalRule,
  FormSection,
  Question,
  QuestionType,
  ResearchDimension,
  ResearchObjective,
} from "@/types/domain";

const QUESTION_TYPES: Array<{ type: QuestionType; label: string }> = [
  { type: "short_text", label: "Short text" },
  { type: "long_text", label: "Long text" },
  { type: "single_choice", label: "Multiple choice (single)" },
  { type: "multiple_choice", label: "Checkboxes (multi-select)" },
  { type: "dropdown", label: "Dropdown" },
  { type: "yes_no", label: "Yes / No" },
  { type: "number", label: "Number" },
  { type: "rating", label: "Rating scale" },
  { type: "linear_scale", label: "Linear scale" },
  { type: "email", label: "Email" },
  { type: "phone", label: "Phone" },
  { type: "date", label: "Date" },
  { type: "time", label: "Time" },
  { type: "file_upload", label: "File upload" },
  { type: "statement", label: "Statement / Info block" },
];

function tempId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

interface BuilderSnapshot {
  title: string;
  description: string;
  coverImageUrl: string | null;
  sections: FormSection[];
  questions: Question[];
  rules: ConditionalRule[];
}

export function FormBuilder({
  data,
  onRefresh,
}: {
  data: FullProjectData;
  onRefresh: () => void;
}) {
  const { toast } = useToast();
  const [subMode, setSubMode] = useState<"form" | "research">("form");
  const [mobilePane, setMobilePane] = useState<"canvas" | "inspector">("canvas");

  // Form editor state
  const [title, setTitle] = useState(data.form.title);
  const [description, setDescription] = useState(data.form.description);
  const [coverImageUrl, setCoverImageUrl] = useState<string | null>(
    data.project.cover_image_url
  );
  const [sections, setSections] = useState<FormSection[]>(data.sections);
  const [questions, setQuestions] = useState<Question[]>(data.questions);
  const [rules, setRules] = useState<ConditionalRule[]>(data.conditionalRules);

  const [selectedQId, setSelectedQId] = useState<string | null>(
    data.questions[0]?.id ?? null
  );
  const [draggedQId, setDraggedQId] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"saved" | "dirty" | "saving" | "error">("saved");
  const [previewOpen, setPreviewOpen] = useState(false);

  // Undo/Redo stacks
  const [undoStack, setUndoStack] = useState<BuilderSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<BuilderSnapshot[]>([]);

  // Research & Conversational Config state
  const [objectives, setObjectives] = useState<ResearchObjective[]>(data.objectives);
  const [dimensions, setDimensions] = useState<ResearchDimension[]>(data.dimensions);
  const [targetGroup, setTargetGroup] = useState(data.settings.target_respondent_group);
  const [tone, setTone] = useState(data.settings.conversation_tone);
  const [maxTurns, setMaxTurns] = useState(data.settings.max_turns);
  const [completionCriteria, setCompletionCriteria] = useState(
    data.settings.completion_criteria
  );
  const [savingResearch, setSavingResearch] = useState(false);
  const [generatingConfig, setGeneratingConfig] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const isFirstRender = useRef(true);
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Protect unsaved form edits from deployment update reloads
  useEffect(() => {
    if (saveState === "dirty" || saveState === "saving") {
      return registerActiveWork(`builder:${data.project.id}`);
    }
  }, [saveState, data.project.id]);

  const snapshot = useCallback(
    (): BuilderSnapshot => ({
      title,
      description,
      coverImageUrl,
      sections: JSON.parse(JSON.stringify(sections)),
      questions: JSON.parse(JSON.stringify(questions)),
      rules: JSON.parse(JSON.stringify(rules)),
    }),
    [title, description, coverImageUrl, sections, questions, rules]
  );

  const pushUndo = useCallback(() => {
    setUndoStack((prev) => [...prev.slice(-24), snapshot()]);
    setRedoStack([]);
  }, [snapshot]);

  const applySnapshot = (snap: BuilderSnapshot) => {
    setTitle(snap.title);
    setDescription(snap.description);
    setCoverImageUrl(snap.coverImageUrl);
    setSections(snap.sections);
    setQuestions(snap.questions);
    setRules(snap.rules);
    setSaveState("dirty");
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, snapshot()]);
    setUndoStack((u) => u.slice(0, -1));
    applySnapshot(prev);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, snapshot()]);
    setRedoStack((r) => r.slice(0, -1));
    applySnapshot(next);
  };

  const persistForm = useCallback(
    async (silent = false) => {
      setSaveState("saving");
      try {
        const res = await fetch(`/api/projects/${data.project.id}/form`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: title.trim() || "Untitled Form",
            description,
            cover_image_url: coverImageUrl,
            sections: sections.map((s) => ({
              id: s.id,
              title: s.title.trim() || "Untitled Section",
              description: s.description,
              has_page_break: s.has_page_break,
            })),
            questions: questions.map((q) => ({
              id: q.id,
              section_id: q.section_id,
              type: q.type,
              title: q.title.trim() || "Untitled Question",
              description: q.description,
              placeholder: q.placeholder,
              required: q.required,
              validation: q.validation,
              dimension_id: q.dimension_id,
              options: q.options.map((o) => ({
                id: o.id,
                label: o.label.trim() || "Option",
                value: o.value.trim() || o.label.trim() || "Option",
              })),
            })),
            conditionalRules: rules,
          }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error ?? "Save failed");
        }
        setSaveState("saved");
        if (!silent) {
          toast({ title: "Form saved", variant: "success" });
        }
      } catch (err) {
        setSaveState("error");
        if (!silent) {
          toast({
            title: "Save failed",
            description: err instanceof Error ? err.message : "Could not save changes.",
            variant: "error",
          });
        }
      }
    },
    [data.project.id, title, description, coverImageUrl, sections, questions, rules, toast]
  );

  // Debounced autosave
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    setSaveState("dirty");
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    autosaveTimer.current = setTimeout(() => {
      persistForm(true);
    }, 1500);
    return () => {
      if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    };
  }, [title, description, coverImageUrl, sections, questions, rules, persistForm]);

  // Warn on unload if unsaved
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (saveState === "dirty" || saveState === "saving") {
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [saveState]);

  function addSection() {
    pushUndo();
    const id = tempId("sec");
    setSections((prev) => [
      ...prev,
      {
        id,
        form_id: data.form.id,
        title: `Section ${prev.length + 1}`,
        description: "",
        order_index: prev.length,
        has_page_break: true,
      },
    ]);
  }

  function moveSection(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= sections.length) return;
    pushUndo();
    const copy = [...sections];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    setSections(copy.map((s, i) => ({ ...s, order_index: i })));
  }

  function deleteSection(secId: string) {
    if (sections.length <= 1) {
      toast({ title: "A form must have at least one section", variant: "warning" });
      return;
    }
    pushUndo();
    const fallbackId = sections.find((s) => s.id !== secId)!.id;
    setQuestions((prev) =>
      prev.map((q) => (q.section_id === secId ? { ...q, section_id: fallbackId } : q))
    );
    setSections((prev) => prev.filter((s) => s.id !== secId));
  }

  function addQuestion(sectionId: string, type: QuestionType = "short_text") {
    pushUndo();
    const qId = tempId("q");
    const needsOptions =
      type === "single_choice" || type === "multiple_choice" || type === "dropdown";
    const newQ: Question = {
      id: qId,
      form_id: data.form.id,
      section_id: sectionId,
      type,
      title:
        type === "statement"
          ? "Information notice"
          : `New ${QUESTION_TYPES.find((t) => t.type === type)?.label ?? "question"}`,
      description: "",
      placeholder: "",
      required: false,
      order_index: questions.filter((q) => q.section_id === sectionId).length,
      validation:
        type === "linear_scale"
          ? { scaleMin: 1, scaleMax: 5, scaleMinLabel: "Low", scaleMaxLabel: "High" }
          : type === "rating"
          ? { ratingMax: 5 }
          : {},
      dimension_id: null,
      options: needsOptions
        ? [
            { id: tempId("opt"), question_id: qId, label: "Option 1", value: "Option 1", order_index: 0 },
            { id: tempId("opt"), question_id: qId, label: "Option 2", value: "Option 2", order_index: 1 },
          ]
        : [],
    };
    setQuestions((prev) => [...prev, newQ]);
    setSelectedQId(qId);
  }

  function updateQuestion(qId: string, patch: Partial<Question>) {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== qId) return q;
        const updated = { ...q, ...patch };
        if (
          patch.type &&
          ["single_choice", "multiple_choice", "dropdown"].includes(patch.type) &&
          updated.options.length === 0
        ) {
          updated.options = [
            { id: tempId("opt"), question_id: qId, label: "Option 1", value: "Option 1", order_index: 0 },
            { id: tempId("opt"), question_id: qId, label: "Option 2", value: "Option 2", order_index: 1 },
          ];
        }
        return updated;
      })
    );
  }

  function duplicateQuestion(q: Question) {
    pushUndo();
    const newId = tempId("q");
    const copy: Question = {
      ...JSON.parse(JSON.stringify(q)),
      id: newId,
      title: `${q.title} (Copy)`,
      options: q.options.map((o) => ({ ...o, id: tempId("opt"), question_id: newId })),
    };
    setQuestions((prev) => {
      const idx = prev.findIndex((x) => x.id === q.id);
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next.map((x, i) => ({ ...x, order_index: i }));
    });
    setSelectedQId(newId);
  }

  function deleteQuestion(qId: string) {
    pushUndo();
    setQuestions((prev) => prev.filter((q) => q.id !== qId));
    setRules((prev) =>
      prev.filter((r) => r.source_question_id !== qId && r.target_id !== qId)
    );
    if (selectedQId === qId) {
      setSelectedQId(questions.find((q) => q.id !== qId)?.id ?? null);
    }
  }

  function reorderQuestion(sourceId: string, targetId: string) {
    if (sourceId === targetId) return;
    pushUndo();
    setQuestions((prev) => {
      const fromIdx = prev.findIndex((q) => q.id === sourceId);
      const toIdx = prev.findIndex((q) => q.id === targetId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      moved.section_id = copy[toIdx]?.section_id ?? moved.section_id;
      copy.splice(toIdx, 0, moved);
      return copy.map((q, i) => ({ ...q, order_index: i }));
    });
  }

  function moveQuestionInSection(qId: string, dir: -1 | 1) {
    const q = questions.find((x) => x.id === qId);
    if (!q) return;
    const inSec = questions.filter((x) => x.section_id === q.section_id);
    const localIdx = inSec.findIndex((x) => x.id === qId);
    const swap = inSec[localIdx + dir];
    if (!swap) return;
    reorderQuestion(qId, swap.id);
  }

  async function handleCoverUpload(file: File) {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("projectId", data.project.id);
    const res = await fetch("/api/uploads", { method: "POST", body: fd });
    const json = await res.json();
    if (res.ok) {
      setCoverImageUrl(json.url);
      toast({ title: "Cover image uploaded", variant: "success" });
    } else {
      toast({ title: "Upload failed", description: json.error, variant: "error" });
    }
  }

  async function handleTogglePublish() {
    setPublishing(true);
    try {
      await persistForm(true);
      const nextStatus = data.project.status === "published" ? "draft" : "published";
      const res = await fetch(`/api/projects/${data.project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) throw new Error("Failed to update status");
      toast({
        title: nextStatus === "published" ? "Project published" : "Moved to draft",
        description:
          nextStatus === "published"
            ? `Public URL ready at /c/${data.project.slug}`
            : "Public collection paused.",
        variant: "success",
      });
      onRefresh();
    } catch {
      toast({ title: "Status update failed", variant: "error" });
    } finally {
      setPublishing(false);
    }
  }

  async function saveResearchConfig() {
    setSavingResearch(true);
    try {
      const res = await fetch(`/api/projects/${data.project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          objectives: objectives.map((o) => ({
            id: o.id.startsWith("obj-") ? undefined : o.id,
            title: o.title,
            description: o.description,
          })),
          dimensions: dimensions.map((d) => ({
            id: d.id.startsWith("dim-") ? undefined : d.id,
            name: d.name,
            description: d.description,
            priority: d.priority,
            exploration_prompts: d.exploration_prompts,
          })),
          settings: {
            target_respondent_group: targetGroup,
            conversation_tone: tone,
            max_turns: maxTurns,
            completion_criteria: completionCriteria,
          },
        }),
      });
      if (!res.ok) throw new Error("Save failed");
      toast({ title: "Research framework saved", variant: "success" });
      onRefresh();
    } catch {
      toast({ title: "Could not save research configuration", variant: "error" });
    } finally {
      setSavingResearch(false);
    }
  }

  async function aiGenerateResearchConfig() {
    setGeneratingConfig(true);
    try {
      const res = await fetch(`/api/projects/${data.project.id}/generate-config`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: `${title}. ${description}` }),
      });
      const gen = await res.json();
      if (!res.ok) throw new Error(gen.error ?? "Generation failed");

      setObjectives(
        (gen.objectives ?? []).map(
          (o: { title: string; description: string }, idx: number) => ({
            id: tempId("obj"),
            project_id: data.project.id,
            title: o.title,
            description: o.description ?? "",
            order_index: idx,
            created_at: new Date().toISOString(),
          })
        )
      );
      setDimensions(
        (gen.dimensions ?? []).map(
          (
            d: {
              name: string;
              description: string;
              priority: "required" | "optional" | "exploratory";
              exploration_prompts: string[];
            },
            idx: number
          ) => ({
            id: tempId("dim"),
            project_id: data.project.id,
            name: d.name,
            description: d.description ?? "",
            priority: d.priority ?? "required",
            exploration_prompts: d.exploration_prompts ?? [],
            order_index: idx,
            created_at: new Date().toISOString(),
          })
        )
      );
      if (gen.target_respondent_group) setTargetGroup(gen.target_respondent_group);
      if (gen.conversation_tone) setTone(gen.conversation_tone);
      if (gen.max_turns) setMaxTurns(gen.max_turns);
      if (gen.completion_criteria) setCompletionCriteria(gen.completion_criteria);

      toast({
        title: "Research framework generated",
        description: gen.simulated
          ? "Drafted using Demo AI Engine. Review and save."
          : "Drafted by AI. Review and save.",
        variant: "success",
      });
    } catch {
      toast({ title: "AI generation failed", variant: "error" });
    } finally {
      setGeneratingConfig(false);
    }
  }

  const selectedQ = questions.find((q) => q.id === selectedQId) ?? null;

  return (
    <div className="space-y-4">
      {/* Builder Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-0.5">
            <button
              type="button"
              onClick={() => setSubMode("form")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[12px] font-medium cursor-pointer",
                subMode === "form"
                  ? "bg-[var(--bg-primary)] text-[var(--text-primary)] shadow-2xs"
                  : "text-[var(--text-secondary)]"
              )}
            >
              <FileText className="h-3.5 w-3.5" /> Form Questions
            </button>
            <button
              type="button"
              onClick={() => setSubMode("research")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[12px] font-medium cursor-pointer",
                subMode === "research"
                  ? "bg-[var(--bg-primary)] text-[var(--text-primary)] shadow-2xs"
                  : "text-[var(--text-secondary)]"
              )}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#14B8A6]" /> Research & AI Config
            </button>
          </div>

          <span className="hidden sm:inline-flex items-center gap-1 text-[12px] text-[var(--text-muted)]">
            {saveState === "saving" && (
              <>
                <Loader2 className="h-3 w-3 animate-spin" /> Saving...
              </>
            )}
            {saveState === "saved" && (
              <>
                <Check className="h-3 w-3 text-[#22C55E]" /> Saved
              </>
            )}
            {saveState === "dirty" && "Unsaved changes"}
            {saveState === "error" && (
              <span className="text-[#EF4444]">Save failed</span>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {subMode === "form" && (
            <>
              <Button
                variant="ghost"
                size="icon"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                title="Undo"
                aria-label="Undo"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title="Redo"
                aria-label="Redo"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => persistForm(false)}
                disabled={saveState === "saving"}
              >
                Save
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPreviewOpen(true)}
              >
                <Eye className="h-3.5 w-3.5" /> Preview
              </Button>
            </>
          )}
          <Button
            variant={data.project.status === "published" ? "secondary" : "primary"}
            size="sm"
            onClick={handleTogglePublish}
            loading={publishing}
          >
            {data.project.status === "published" ? "Published ✓" : "Publish"}
          </Button>
        </div>
      </div>

      {subMode === "research" ? (
        /* Research & Conversational Configuration Panel */
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[15px] font-semibold">Research Objectives</h2>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    Define what the conversational AI interviewer and analysis engine should investigate.
                  </p>
                </div>
                <Button
                  variant="ai"
                  size="xs"
                  onClick={aiGenerateResearchConfig}
                  loading={generatingConfig}
                >
                  <Sparkles className="h-3.5 w-3.5" /> Generate with AI
                </Button>
              </div>

              <div className="space-y-2.5">
                {objectives.map((obj, idx) => (
                  <div
                    key={obj.id}
                    className="rounded border border-[var(--border-primary)] p-3 space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      <Input
                        value={obj.title}
                        onChange={(e) =>
                          setObjectives((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, title: e.target.value } : x
                            )
                          )
                        }
                        placeholder="Objective title"
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() =>
                          setObjectives((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label="Remove objective"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <Input
                      value={obj.description}
                      onChange={(e) =>
                        setObjectives((prev) =>
                          prev.map((x, i) =>
                            i === idx ? { ...x, description: e.target.value } : x
                          )
                        )
                      }
                      placeholder="Brief methodological context..."
                    />
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() =>
                    setObjectives((prev) => [
                      ...prev,
                      {
                        id: tempId("obj"),
                        project_id: data.project.id,
                        title: "",
                        description: "",
                        order_index: prev.length,
                        created_at: new Date().toISOString(),
                      },
                    ])
                  }
                >
                  <Plus className="h-3.5 w-3.5" /> Add Objective
                </Button>
              </div>
            </div>

            <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-4">
              <div>
                <h2 className="text-[15px] font-semibold">Research Dimensions & Coverage Areas</h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Dimensions guide adaptive follow-up questioning and track interview coverage without rigid scripts.
                </p>
              </div>

              <div className="space-y-3">
                {dimensions.map((dim, idx) => (
                  <div
                    key={dim.id}
                    className="rounded border border-[var(--border-primary)] p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        value={dim.name}
                        onChange={(e) =>
                          setDimensions((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, name: e.target.value } : x
                            )
                          )
                        }
                        placeholder="Dimension name (e.g. Study Habits)"
                        className="flex-1 min-w-[180px]"
                      />
                      <Select
                        value={dim.priority}
                        onChange={(e) =>
                          setDimensions((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    priority: e.target.value as ResearchDimension["priority"],
                                  }
                                : x
                            )
                          )
                        }
                        className="w-32"
                      >
                        <option value="required">Required</option>
                        <option value="optional">Optional</option>
                        <option value="exploratory">Exploratory</option>
                      </Select>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() =>
                          setDimensions((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label="Remove dimension"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <Input
                      value={dim.description}
                      onChange={(e) =>
                        setDimensions((prev) =>
                          prev.map((x, i) =>
                            i === idx ? { ...x, description: e.target.value } : x
                          )
                        )
                      }
                      placeholder="What signals belong to this dimension?"
                    />
                    <Input
                      value={dim.exploration_prompts[0] ?? ""}
                      onChange={(e) =>
                        setDimensions((prev) =>
                          prev.map((x, i) =>
                            i === idx
                              ? { ...x, exploration_prompts: e.target.value ? [e.target.value] : [] }
                              : x
                          )
                        )
                      }
                      placeholder="Suggested exploration prompt (optional)"
                    />
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() =>
                    setDimensions((prev) => [
                      ...prev,
                      {
                        id: tempId("dim"),
                        project_id: data.project.id,
                        name: "",
                        description: "",
                        priority: "required",
                        exploration_prompts: [],
                        order_index: prev.length,
                        created_at: new Date().toISOString(),
                      },
                    ])
                  }
                >
                  <Plus className="h-3.5 w-3.5" /> Add Dimension
                </Button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-4">
              <h2 className="text-[15px] font-semibold">Interviewer Parameters</h2>
              <div>
                <Label htmlFor="cfg-target">Target respondent group</Label>
                <Input
                  id="cfg-target"
                  value={targetGroup}
                  onChange={(e) => setTargetGroup(e.target.value)}
                  placeholder="e.g. Undergraduate students in Years 1–4"
                />
              </div>
              <div>
                <Label htmlFor="cfg-tone">Conversation tone</Label>
                <Select
                  id="cfg-tone"
                  value={tone}
                  onChange={(e) =>
                    setTone(e.target.value as typeof tone)
                  }
                >
                  <option value="neutral_academic">Neutral & academic</option>
                  <option value="warm_empathetic">Warm & empathetic</option>
                  <option value="concise_direct">Concise & direct</option>
                  <option value="exploratory">Exploratory & probing</option>
                </Select>
              </div>
              <div>
                <Label htmlFor="cfg-turns">Maximum conversation turns ({maxTurns})</Label>
                <Input
                  id="cfg-turns"
                  type="number"
                  min={2}
                  max={20}
                  value={maxTurns}
                  onChange={(e) => setMaxTurns(Number(e.target.value) || 8)}
                />
              </div>
              <div>
                <Label htmlFor="cfg-criteria">Completion criteria</Label>
                <Textarea
                  id="cfg-criteria"
                  value={completionCriteria}
                  onChange={(e) => setCompletionCriteria(e.target.value)}
                  className="min-h-[84px]"
                />
              </div>
              <Button
                className="w-full"
                onClick={saveResearchConfig}
                loading={savingResearch}
              >
                Save Research Configuration
              </Button>
            </div>
          </div>
        </div>
      ) : (
        /* 2-Column Main Canvas + Right Inspector Properties Panel (with Mobile Pane Switcher on < lg) */
        <div className="space-y-3">
          <div className="flex lg:hidden rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-0.5">
            <button
              type="button"
              onClick={() => setMobilePane("canvas")}
              className={cn(
                "flex-1 rounded py-1.5 text-[12px] font-medium transition-colors duration-[120ms] cursor-pointer",
                mobilePane === "canvas"
                  ? "bg-[var(--bg-primary)] text-[var(--text-primary)] shadow-2xs"
                  : "text-[var(--text-secondary)]"
              )}
            >
              Questions ({questions.length})
            </button>
            <button
              type="button"
              onClick={() => setMobilePane("inspector")}
              className={cn(
                "flex-1 rounded py-1.5 text-[12px] font-medium transition-colors duration-[120ms] cursor-pointer",
                mobilePane === "inspector"
                  ? "bg-[var(--bg-primary)] text-[var(--text-primary)] shadow-2xs"
                  : "text-[var(--text-secondary)]"
              )}
            >
              Properties {selectedQ ? "· Selected" : ""}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
          {/* Main Canvas */}
          <div className={cn("lg:col-span-8 space-y-4", mobilePane !== "canvas" && "hidden lg:block")}>
            {/* Form Header Card */}
            <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-3">
              {coverImageUrl && (
                <div className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={coverImageUrl}
                    alt="Cover"
                    className="h-32 w-full rounded object-cover border border-[var(--border-primary)]"
                  />
                  <Button
                    variant="secondary"
                    size="xs"
                    className="absolute right-2 top-2"
                    onClick={() => setCoverImageUrl(null)}
                  >
                    Remove cover
                  </Button>
                </div>
              )}
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full bg-transparent text-[20px] font-semibold tracking-tight focus:outline-none"
                placeholder="Form title"
              />
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Add a clear form description or instructions for respondents..."
                className="min-h-[58px]"
              />
              <div className="flex items-center justify-between text-[12px]">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{coverImageUrl ? "Change cover image" : "Add cover image"}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleCoverUpload(f);
                    }}
                  />
                </label>
                <span className="text-[var(--text-muted)]">
                  {sections.length} section{sections.length === 1 ? "" : "s"} · {questions.length}{" "}
                  question{questions.length === 1 ? "" : "s"}
                </span>
              </div>
            </div>

            {/* Sections & Question Blocks */}
            {sections.map((sec, sIdx) => {
              const secQuestions = questions.filter((q) => q.section_id === sec.id);
              return (
                <div
                  key={sec.id}
                  className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] overflow-hidden"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]/50 px-4 py-2.5">
                    <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                      <Layers className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
                      <input
                        value={sec.title}
                        onChange={(e) =>
                          setSections((prev) =>
                            prev.map((s) =>
                              s.id === sec.id ? { ...s, title: e.target.value } : s
                            )
                          )
                        }
                        className="w-full bg-transparent text-[13px] font-semibold focus:outline-none"
                        placeholder="Section title"
                      />
                    </div>
                    <div className="flex items-center gap-1">
                      <label className="mr-2 inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                        <input
                          type="checkbox"
                          checked={sec.has_page_break}
                          onChange={(e) =>
                            setSections((prev) =>
                              prev.map((s) =>
                                s.id === sec.id
                                  ? { ...s, has_page_break: e.target.checked }
                                  : s
                              )
                            )
                          }
                          className="accent-[#14B8A6]"
                        />
                        Page break
                      </label>
                      <button
                        type="button"
                        onClick={() => moveSection(sIdx, -1)}
                        disabled={sIdx === 0}
                        className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-30 cursor-pointer"
                        title="Move section up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveSection(sIdx, 1)}
                        disabled={sIdx === sections.length - 1}
                        className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-30 cursor-pointer"
                        title="Move section down"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      {sections.length > 1 && (
                        <button
                          type="button"
                          onClick={() => deleteSection(sec.id)}
                          className="rounded p-1 text-[var(--text-secondary)] hover:text-[#EF4444] cursor-pointer"
                          title="Delete section"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="p-3 space-y-2.5">
                    {secQuestions.length === 0 ? (
                      <div className="rounded border border-dashed border-[var(--border-primary)] py-5 text-center text-[12px] text-[var(--text-muted)]">
                        No questions in this section yet.
                      </div>
                    ) : (
                      secQuestions.map((q) => {
                        const isSelected = q.id === selectedQId;
                        const hasRule = rules.some(
                          (r) => r.source_question_id === q.id || r.target_id === q.id
                        );
                        return (
                          <div
                            key={q.id}
                            draggable
                            onDragStart={() => setDraggedQId(q.id)}
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={() => {
                              if (draggedQId) reorderQuestion(draggedQId, q.id);
                              setDraggedQId(null);
                            }}
                            onClick={() => setSelectedQId(q.id)}
                            className={cn(
                              "group rounded-md border p-3.5 transition-colors cursor-pointer",
                              isSelected
                                ? "border-[#14B8A6] bg-[#14B8A6]/[0.03]"
                                : "border-[var(--border-primary)] bg-[var(--bg-primary)] hover:border-[var(--text-muted)]"
                            )}
                          >
                            <div className="flex items-start gap-2">
                              <GripVertical className="mt-1 h-4 w-4 shrink-0 cursor-grab text-[var(--text-muted)]" />
                              <div className="min-w-0 flex-1 space-y-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <input
                                    value={q.title}
                                    onChange={(e) =>
                                      updateQuestion(q.id, { title: e.target.value })
                                    }
                                    className="flex-1 min-w-[180px] bg-transparent text-[14px] font-medium focus:outline-none"
                                    placeholder="Question title"
                                  />
                                  <Badge variant="neutral">
                                    {QUESTION_TYPES.find((t) => t.type === q.type)?.label}
                                  </Badge>
                                  {q.required && <Badge variant="red">Required</Badge>}
                                  {hasRule && (
                                    <Badge variant="teal">
                                      <GitBranch className="h-2.5 w-2.5" /> Logic
                                    </Badge>
                                  )}
                                </div>

                                {q.description && (
                                  <div className="text-[12px] text-[var(--text-secondary)]">
                                    {q.description}
                                  </div>
                                )}

                                {(q.type === "single_choice" ||
                                  q.type === "multiple_choice" ||
                                  q.type === "dropdown") && (
                                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                                    {q.options.map((o) => (
                                      <span
                                        key={o.id}
                                        className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]"
                                      >
                                        {o.label}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>

                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    moveQuestionInSection(q.id, -1);
                                  }}
                                  className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                                  title="Move up"
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    moveQuestionInSection(q.id, 1);
                                  }}
                                  className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                                  title="Move down"
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    duplicateQuestion(q);
                                  }}
                                  className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                                  title="Duplicate question"
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    deleteQuestion(q.id);
                                  }}
                                  className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[#EF4444] cursor-pointer"
                                  title="Delete question"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}

                    {/* Quick Add Question Bar */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => addQuestion(sec.id, "short_text")}
                      >
                        <Plus className="h-3 w-3" /> Short text
                      </Button>
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => addQuestion(sec.id, "long_text")}
                      >
                        <Plus className="h-3 w-3" /> Long text
                      </Button>
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => addQuestion(sec.id, "single_choice")}
                      >
                        <Plus className="h-3 w-3" /> Multiple choice
                      </Button>
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => addQuestion(sec.id, "linear_scale")}
                      >
                        <Plus className="h-3 w-3" /> Scale
                      </Button>
                      <Select
                        aria-label="Add other question type"
                        value=""
                        onChange={(e) => {
                          if (e.target.value) {
                            addQuestion(sec.id, e.target.value as QuestionType);
                          }
                        }}
                        className="h-7 w-40 text-[12px]"
                      >
                        <option value="">+ More types...</option>
                        {QUESTION_TYPES.map((qt) => (
                          <option key={qt.type} value={qt.type}>
                            {qt.label}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>
                </div>
              );
            })}

            <Button variant="secondary" size="sm" onClick={addSection} className="w-full">
              <Plus className="h-3.5 w-3.5" /> Add Section / Page Break
            </Button>
          </div>

          {/* Right Properties & Conditional Logic Panel */}
          <aside className={cn("lg:col-span-4 lg:sticky lg:top-4 space-y-4", mobilePane !== "inspector" && "hidden lg:block")}>
            <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4 space-y-4">
              <div className="border-b border-[var(--border-subtle)] pb-2.5">
                <h2 className="text-[13px] font-semibold">Question Properties</h2>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Select any question block to configure validation, options, and logic.
                </p>
              </div>

              {!selectedQ ? (
                <div className="py-6 text-center text-[12px] text-[var(--text-muted)]">
                  Click a question on the canvas to edit its properties.
                </div>
              ) : (
                <div className="space-y-3.5">
                  <div>
                    <Label htmlFor="prop-type">Question type</Label>
                    <Select
                      id="prop-type"
                      value={selectedQ.type}
                      onChange={(e) => {
                        pushUndo();
                        updateQuestion(selectedQ.id, {
                          type: e.target.value as QuestionType,
                        });
                      }}
                    >
                      {QUESTION_TYPES.map((qt) => (
                        <option key={qt.type} value={qt.type}>
                          {qt.label}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div>
                    <Label htmlFor="prop-desc">Help text / description</Label>
                    <Input
                      id="prop-desc"
                      value={selectedQ.description}
                      onChange={(e) =>
                        updateQuestion(selectedQ.id, { description: e.target.value })
                      }
                      placeholder="Optional guidance for respondents"
                    />
                  </div>

                  {selectedQ.type !== "statement" && (
                    <>
                      <div>
                        <Label htmlFor="prop-ph">Placeholder</Label>
                        <Input
                          id="prop-ph"
                          value={selectedQ.placeholder}
                          onChange={(e) =>
                            updateQuestion(selectedQ.id, { placeholder: e.target.value })
                          }
                          placeholder="Input placeholder..."
                        />
                      </div>

                      <div className="flex items-center justify-between rounded border border-[var(--border-primary)] px-3 py-2">
                        <span className="text-[12px] font-medium">Required question</span>
                        <Switch
                          checked={selectedQ.required}
                          onCheckedChange={(v) =>
                            updateQuestion(selectedQ.id, { required: v })
                          }
                          aria-label="Required question"
                        />
                      </div>
                    </>
                  )}

                  {dimensions.length > 0 && (
                    <div>
                      <Label htmlFor="prop-dim">Research dimension</Label>
                      <Select
                        id="prop-dim"
                        value={selectedQ.dimension_id ?? ""}
                        onChange={(e) =>
                          updateQuestion(selectedQ.id, {
                            dimension_id: e.target.value || null,
                          })
                        }
                      >
                        <option value="">None</option>
                        {dimensions.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                  )}

                  {/* Options Editor */}
                  {(selectedQ.type === "single_choice" ||
                    selectedQ.type === "multiple_choice" ||
                    selectedQ.type === "dropdown") && (
                    <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                      <Label>Answer options</Label>
                      {selectedQ.options.map((opt, idx) => (
                        <div key={opt.id} className="flex items-center gap-1.5">
                          <Input
                            value={opt.label}
                            onChange={(e) => {
                              const val = e.target.value;
                              const next = selectedQ.options.map((o, i) =>
                                i === idx ? { ...o, label: val, value: val } : o
                              );
                              updateQuestion(selectedQ.id, { options: next });
                            }}
                          />
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={selectedQ.options.length <= 1}
                            onClick={() =>
                              updateQuestion(selectedQ.id, {
                                options: selectedQ.options.filter((_, i) => i !== idx),
                              })
                            }
                            aria-label="Remove option"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      ))}
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() =>
                          updateQuestion(selectedQ.id, {
                            options: [
                              ...selectedQ.options,
                              {
                                id: tempId("opt"),
                                question_id: selectedQ.id,
                                label: `Option ${selectedQ.options.length + 1}`,
                                value: `Option ${selectedQ.options.length + 1}`,
                                order_index: selectedQ.options.length,
                              },
                            ],
                          })
                        }
                      >
                        <Plus className="h-3 w-3" /> Add option
                      </Button>
                    </div>
                  )}

                  {/* Numeric / Scale Validation */}
                  {selectedQ.type === "number" && (
                    <div className="grid grid-cols-2 gap-2 border-t border-[var(--border-subtle)] pt-3">
                      <div>
                        <Label>Min</Label>
                        <Input
                          type="number"
                          value={selectedQ.validation.min ?? ""}
                          onChange={(e) =>
                            updateQuestion(selectedQ.id, {
                              validation: {
                                ...selectedQ.validation,
                                min: e.target.value === "" ? null : Number(e.target.value),
                              },
                            })
                          }
                        />
                      </div>
                      <div>
                        <Label>Max</Label>
                        <Input
                          type="number"
                          value={selectedQ.validation.max ?? ""}
                          onChange={(e) =>
                            updateQuestion(selectedQ.id, {
                              validation: {
                                ...selectedQ.validation,
                                max: e.target.value === "" ? null : Number(e.target.value),
                              },
                            })
                          }
                        />
                      </div>
                    </div>
                  )}

                  {selectedQ.type === "linear_scale" && (
                    <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label>Scale min</Label>
                          <Input
                            type="number"
                            value={selectedQ.validation.scaleMin ?? 1}
                            onChange={(e) =>
                              updateQuestion(selectedQ.id, {
                                validation: {
                                  ...selectedQ.validation,
                                  scaleMin: Number(e.target.value) || 1,
                                },
                              })
                            }
                          />
                        </div>
                        <div>
                          <Label>Scale max</Label>
                          <Input
                            type="number"
                            value={selectedQ.validation.scaleMax ?? 5}
                            onChange={(e) =>
                              updateQuestion(selectedQ.id, {
                                validation: {
                                  ...selectedQ.validation,
                                  scaleMax: Math.min(10, Number(e.target.value) || 5),
                                },
                              })
                            }
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <Input
                          placeholder="Min label"
                          value={selectedQ.validation.scaleMinLabel ?? ""}
                          onChange={(e) =>
                            updateQuestion(selectedQ.id, {
                              validation: {
                                ...selectedQ.validation,
                                scaleMinLabel: e.target.value,
                              },
                            })
                          }
                        />
                        <Input
                          placeholder="Max label"
                          value={selectedQ.validation.scaleMaxLabel ?? ""}
                          onChange={(e) =>
                            updateQuestion(selectedQ.id, {
                              validation: {
                                ...selectedQ.validation,
                                scaleMaxLabel: e.target.value,
                              },
                            })
                          }
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Conditional Branching Rules Panel */}
            <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[13px] font-semibold">
                  <GitBranch className="h-3.5 w-3.5 text-[#14B8A6]" />
                  Conditional Logic
                </div>
                <Button
                  variant="outline"
                  size="xs"
                  disabled={questions.length < 2}
                  onClick={() => {
                    pushUndo();
                    setRules((prev) => [
                      ...prev,
                      {
                        id: tempId("rule"),
                        form_id: data.form.id,
                        source_question_id: selectedQ?.id ?? questions[0].id,
                        operator: "equals",
                        value: "Yes",
                        action: "show_question",
                        target_id:
                          questions.find((q) => q.id !== (selectedQ?.id ?? questions[0].id))?.id ??
                          questions[0].id,
                      },
                    ]);
                  }}
                >
                  <Plus className="h-3 w-3" /> Add Rule
                </Button>
              </div>

              {rules.length === 0 ? (
                <p className="text-[12px] text-[var(--text-muted)]">
                  No conditional rules yet. Show follow-up questions or skip sections based on respondent answers.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {rules.map((r) => (
                    <div
                      key={r.id}
                      className="rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)]/50 p-2.5 space-y-2 text-[12px]"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-[11px] text-[var(--text-secondary)]">
                          IF ANSWER TO
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setRules((prev) => prev.filter((x) => x.id !== r.id))
                          }
                          className="text-[var(--text-muted)] hover:text-[#EF4444] cursor-pointer"
                          aria-label="Remove rule"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <Select
                        value={r.source_question_id}
                        onChange={(e) =>
                          setRules((prev) =>
                            prev.map((x) =>
                              x.id === r.id ? { ...x, source_question_id: e.target.value } : x
                            )
                          )
                        }
                        className="h-8 text-[12px]"
                      >
                        {questions.map((q) => (
                          <option key={q.id} value={q.id}>
                            {q.title.slice(0, 42)}
                          </option>
                        ))}
                      </Select>
                      <div className="grid grid-cols-2 gap-1.5">
                        <Select
                          value={r.operator}
                          onChange={(e) =>
                            setRules((prev) =>
                              prev.map((x) =>
                                x.id === r.id
                                  ? { ...x, operator: e.target.value as ConditionalOperator }
                                  : x
                              )
                            )
                          }
                          className="h-8 text-[12px]"
                        >
                          <option value="equals">equals</option>
                          <option value="not_equals">not equals</option>
                          <option value="contains">contains</option>
                          <option value="greater_than">greater than</option>
                          <option value="less_than">less than</option>
                          <option value="is_answered">is answered</option>
                        </Select>
                        {r.operator !== "is_answered" && (
                          <Input
                            value={r.value}
                            onChange={(e) =>
                              setRules((prev) =>
                                prev.map((x) =>
                                  x.id === r.id ? { ...x, value: e.target.value } : x
                                )
                              )
                            }
                            placeholder="Value (e.g. Yes)"
                            className="h-8 text-[12px]"
                          />
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <Select
                          value={r.action}
                          onChange={(e) => {
                            const nextAction = e.target.value as ConditionalAction;
                            const fallbackTarget =
                              nextAction === "skip_to_section"
                                ? sections[sections.length - 1]?.id ?? ""
                                : questions[questions.length - 1]?.id ?? "";
                            setRules((prev) =>
                              prev.map((x) =>
                                x.id === r.id
                                  ? { ...x, action: nextAction, target_id: fallbackTarget }
                                  : x
                              )
                            );
                          }}
                          className="h-8 text-[12px]"
                        >
                          <option value="show_question">Show question</option>
                          <option value="hide_question">Hide question</option>
                          <option value="skip_to_section">Skip to section</option>
                        </Select>
                        <Select
                          value={r.target_id}
                          onChange={(e) =>
                            setRules((prev) =>
                              prev.map((x) =>
                                x.id === r.id ? { ...x, target_id: e.target.value } : x
                              )
                            )
                          }
                          className="h-8 text-[12px]"
                        >
                          {r.action === "skip_to_section"
                            ? sections.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.title}
                                </option>
                              ))
                            : questions.map((q) => (
                                <option key={q.id} value={q.id}>
                                  {q.title.slice(0, 36)}
                                </option>
                              ))}
                        </Select>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
          </div>
        </div>
      )}

      {/* Interactive Live Preview Modal */}
      <Dialog
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="Live Respondent Form Preview"
        description="Test validation, sections, and conditional branching exactly as respondents will experience them."
        maxWidth="max-w-2xl"
      >
        <TraditionalFormRunner
          projectId={data.project.id}
          slug={data.project.slug}
          title={title}
          description={description}
          coverImageUrl={coverImageUrl}
          sections={sections}
          questions={questions}
          conditionalRules={rules}
          consentRequired={data.settings.consent_required}
          consentText={data.settings.consent_text}
          allowAnonymous={data.settings.allow_anonymous}
          confirmationMessage={data.settings.confirmation_message}
          isPreview
        />
      </Dialog>
    </div>
  );
}
