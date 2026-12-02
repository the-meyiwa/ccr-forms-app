"use client";

import React, { useState, useMemo, useRef, useEffect } from "react";
import { CheckCircle2, Star, Upload, ArrowRight, ArrowLeft, AlertCircle, WifiOff, ClipboardList } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea, Select } from "@/components/ui/form-controls";
import { registerActiveWork } from "@/lib/active-work";
import {
  computeVisibility,
  getNextSectionIndex,
  validateQuestionAnswer,
  type AnswerMap,
} from "@/lib/form-logic";
import { cn } from "@/lib/utils";
import type { ConditionalRule, FormSection, Question } from "@/types/domain";

interface TraditionalFormRunnerProps {
  projectId: string;
  slug: string;
  title: string;
  description: string;
  coverImageUrl?: string | null;
  sections: FormSection[];
  questions: Question[];
  conditionalRules: ConditionalRule[];
  consentRequired: boolean;
  consentText: string;
  allowAnonymous: boolean;
  confirmationMessage: string;
  accessCode?: string;
  isPreview?: boolean;
  onComplete?: (submissionId: string) => void;
}

export function TraditionalFormRunner({
  projectId,
  slug,
  title,
  description,
  coverImageUrl,
  sections,
  questions,
  conditionalRules,
  consentRequired,
  consentText,
  allowAnonymous,
  confirmationMessage,
  accessCode,
  isPreview = false,
  onComplete,
}: TraditionalFormRunnerProps) {
  const draftStorageKey = `ccr-form-draft-${slug}`;
  const startedAtRef = useRef<number>(Date.now());
  const submissionKeyRef = useRef<string>(
    `sub-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
  );

  const [answers, setAnswers] = useState<AnswerMap>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sectionIdx, setSectionIdx] = useState(0);
  const [history, setHistory] = useState<number[]>([0]);
  const [consentGiven, setConsentGiven] = useState(!consentRequired);
  const [respondentName, setRespondentName] = useState("");
  const [respondentEmail, setRespondentEmail] = useState("");
  const [uploadingQ, setUploadingQ] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(true);
  const [showReview, setShowReview] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);
  const [completedInfo, setCompletedInfo] = useState<{
    message: string;
    code?: string;
  } | null>(null);

  // Restore saved local draft on mount (non-preview mode)
  useEffect(() => {
    if (isPreview || typeof window === "undefined") return;
    setIsOnline(navigator.onLine);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    try {
      const saved = localStorage.getItem(draftStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as {
          answers?: AnswerMap;
          submissionKey?: string;
        };
        if (parsed.answers && Object.keys(parsed.answers).length > 0) {
          setAnswers(parsed.answers);
          setDraftRestored(true);
        }
        if (parsed.submissionKey) {
          submissionKeyRef.current = parsed.submissionKey;
        }
      }
    } catch {
      // ignore storage errors
    }
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [draftStorageKey, isPreview]);

  // Autosave answers locally + register active work guard so updates never interrupt a respondent
  useEffect(() => {
    if (isPreview || completedInfo) return;
    const hasAnswers = Object.keys(answers).length > 0;
    if (!hasAnswers) return;
    try {
      localStorage.setItem(
        draftStorageKey,
        JSON.stringify({ answers, submissionKey: submissionKeyRef.current })
      );
    } catch {
      // ignore
    }
    return registerActiveWork(`form:${slug}`);
  }, [answers, completedInfo, draftStorageKey, isPreview, slug]);

  const { visibleQuestionIds } = useMemo(
    () => computeVisibility(questions, conditionalRules, answers),
    [questions, conditionalRules, answers]
  );

  const currentSection = sections[sectionIdx] ?? sections[0];
  const sectionQuestions = useMemo(
    () =>
      questions
        .filter((q) => q.section_id === currentSection?.id && visibleQuestionIds.has(q.id))
        .sort((a, b) => a.order_index - b.order_index),
    [questions, currentSection, visibleQuestionIds]
  );

  const isLastSection = sectionIdx >= sections.length - 1;
  const progressPct =
    sections.length > 0 ? Math.round(((sectionIdx + 1) / sections.length) * 100) : 100;

  function setAnswer(questionId: string, value: AnswerMap[string]) {
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
    setErrors((prev) => {
      if (!prev[questionId]) return prev;
      const copy = { ...prev };
      delete copy[questionId];
      return copy;
    });
  }

  function validateCurrentSection(): boolean {
    const nextErrors: Record<string, string> = {};
    for (const q of sectionQuestions) {
      const err = validateQuestionAnswer(q, answers[q.id]);
      if (err) nextErrors[q.id] = err;
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  function handleNextSection(e: React.MouseEvent<HTMLButtonElement>) {
    e.preventDefault();
    if (!validateCurrentSection()) return;
    const nextIdx = getNextSectionIndex(
      sections,
      sectionIdx,
      sectionQuestions,
      conditionalRules,
      answers
    );
    const bounded = Math.min(nextIdx, sections.length - 1);
    setErrors({});
    setSectionIdx(bounded);
    setHistory((prev) => [...prev, bounded]);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handlePrevSection() {
    if (history.length <= 1) return;
    const copy = history.slice(0, -1);
    setHistory(copy);
    setSectionIdx(copy[copy.length - 1]);
  }

  async function handleFileUpload(questionId: string, file: File) {
    setUploadingQ(questionId);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("projectId", projectId);
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Upload failed");
      setAnswer(questionId, `${data.name} (${data.url})`);
    } catch (err) {
      setErrors((prev) => ({
        ...prev,
        [questionId]: err instanceof Error ? err.message : "Upload failed",
      }));
    } finally {
      setUploadingQ(null);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    if (!validateCurrentSection()) return;

    if (consentRequired && !consentGiven) {
      setSubmitError("Please confirm your consent before submitting.");
      return;
    }

    if (isPreview) {
      setCompletedInfo({
        message: `${confirmationMessage} (Preview mode — no response saved to database.)`,
      });
      return;
    }

    setSubmitting(true);
    try {
      const durationSeconds = Math.max(
        1,
        Math.round((Date.now() - startedAtRef.current) / 1000)
      );
      const res = await fetch(`/api/public/${slug}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          answers,
          consentGiven,
          respondentName: respondentName.trim() || undefined,
          respondentEmail: respondentEmail.trim() || undefined,
          durationSeconds,
          clientSubmissionKey: submissionKeyRef.current,
          accessCode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.fieldErrors) setErrors(data.fieldErrors);
        throw new Error(data.error ?? "Submission failed");
      }
      setCompletedInfo({
        message: data.confirmationMessage ?? confirmationMessage,
        code: data.respondentCode,
      });
      try {
        localStorage.removeItem(draftStorageKey);
      } catch {
        // ignore
      }
      onComplete?.(data.submissionId);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Could not submit form.");
    } finally {
      setSubmitting(false);
    }
  }

  if (completedInfo) {
    return (
      <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-8 text-center space-y-3">
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-[#22C55E]/15 text-[#22C55E]">
          <CheckCircle2 className="h-5 w-5" />
        </div>
        <h2 className="text-[18px] font-semibold">Response recorded</h2>
        <p className="mx-auto max-w-md text-[14px] text-[var(--text-secondary)]">
          {completedInfo.message}
        </p>
        {completedInfo.code && (
          <div className="inline-block rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-1 font-mono text-[12px] text-[var(--text-secondary)]">
            Reference ID: {completedInfo.code}
          </div>
        )}
        {isPreview && (
          <div className="pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setCompletedInfo(null);
                setAnswers({});
                setSectionIdx(0);
                setHistory([0]);
              }}
            >
              Reset preview
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* Header */}
      <div className="overflow-hidden rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
        {coverImageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={coverImageUrl}
            alt=""
            className="h-36 w-full object-cover border-b border-[var(--border-primary)]"
          />
        )}
        <div className="p-5 sm:p-6">
          <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
          {description && (
            <p className="mt-1.5 text-[14px] text-[var(--text-secondary)] whitespace-pre-line">
              {description}
            </p>
          )}
          {sections.length > 1 && (
            <div className="mt-4 space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span>
                  Section {sectionIdx + 1} of {sections.length}: {currentSection?.title}
                </span>
                <span>{progressPct}%</span>
              </div>
              <div className="h-1 w-full rounded-full bg-[var(--bg-secondary)] overflow-hidden">
                <div
                  className="h-full bg-[#14B8A6] transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Section Header */}
      {currentSection && (sections.length > 1 || currentSection.description) && (
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)]/50 px-5 py-3.5">
          <h2 className="text-[15px] font-semibold">{currentSection.title}</h2>
          {currentSection.description && (
            <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
              {currentSection.description}
            </p>
          )}
        </div>
      )}

      {/* Questions */}
      <div className="space-y-3.5">
        {sectionQuestions.map((q) => {
          const val = answers[q.id];
          const error = errors[q.id];

          if (q.type === "statement") {
            return (
              <div
                key={q.id}
                className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)]/40 p-5"
              >
                <div className="text-[14px] font-medium">{q.title}</div>
                {q.description && (
                  <p className="mt-1 text-[13px] text-[var(--text-secondary)] whitespace-pre-line">
                    {q.description}
                  </p>
                )}
              </div>
            );
          }

          return (
            <div
              key={q.id}
              className={cn(
                "rounded-md border bg-[var(--bg-elevated)] p-5 transition-colors",
                error ? "border-[#EF4444]" : "border-[var(--border-primary)]"
              )}
            >
              <label
                htmlFor={`q-${q.id}`}
                className="block text-[14px] font-medium text-[var(--text-primary)]"
              >
                {q.title}
                {q.required && <span className="ml-1 text-[#EF4444]">*</span>}
              </label>
              {q.description && (
                <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                  {q.description}
                </p>
              )}

              <div className="mt-3">
                {(q.type === "short_text" ||
                  q.type === "email" ||
                  q.type === "phone" ||
                  q.type === "number" ||
                  q.type === "date" ||
                  q.type === "time") && (
                  <Input
                    id={`q-${q.id}`}
                    type={
                      q.type === "short_text"
                        ? "text"
                        : q.type === "phone"
                        ? "tel"
                        : q.type
                    }
                    value={String(val ?? "")}
                    onChange={(e) => setAnswer(q.id, e.target.value)}
                    placeholder={q.placeholder || "Your answer"}
                    min={q.validation?.min ?? undefined}
                    max={q.validation?.max ?? undefined}
                  />
                )}

                {q.type === "long_text" && (
                  <Textarea
                    id={`q-${q.id}`}
                    value={String(val ?? "")}
                    onChange={(e) => setAnswer(q.id, e.target.value)}
                    placeholder={q.placeholder || "Write your response..."}
                    className="min-h-[96px]"
                  />
                )}

                {q.type === "single_choice" && (
                  <div className="space-y-2">
                    {q.options.map((opt) => {
                      const selected = val === opt.value;
                      return (
                        <label
                          key={opt.id}
                          className={cn(
                            "flex items-center gap-2.5 rounded-md border px-3 py-2 text-[13px] cursor-pointer transition-colors",
                            selected
                              ? "border-[#14B8A6] bg-[#14B8A6]/8"
                              : "border-[var(--border-primary)] hover:bg-[var(--bg-secondary)]"
                          )}
                        >
                          <input
                            type="radio"
                            name={`q-${q.id}`}
                            checked={selected}
                            onChange={() => setAnswer(q.id, opt.value)}
                            className="accent-[#14B8A6]"
                          />
                          <span>{opt.label}</span>
                        </label>
                      );
                    })}
                  </div>
                )}

                {q.type === "multiple_choice" && (
                  <div className="space-y-2">
                    {q.options.map((opt) => {
                      const arr = Array.isArray(val) ? val : [];
                      const checked = arr.includes(opt.value);
                      return (
                        <label
                          key={opt.id}
                          className={cn(
                            "flex items-center gap-2.5 rounded-md border px-3 py-2 text-[13px] cursor-pointer transition-colors",
                            checked
                              ? "border-[#14B8A6] bg-[#14B8A6]/8"
                              : "border-[var(--border-primary)] hover:bg-[var(--bg-secondary)]"
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...arr, opt.value]
                                : arr.filter((x) => x !== opt.value);
                              setAnswer(q.id, next);
                            }}
                            className="accent-[#14B8A6]"
                          />
                          <span>{opt.label}</span>
                        </label>
                      );
                    })}
                  </div>
                )}

                {q.type === "dropdown" && (
                  <Select
                    id={`q-${q.id}`}
                    value={String(val ?? "")}
                    onChange={(e) => setAnswer(q.id, e.target.value)}
                  >
                    <option value="">{q.placeholder || "Select an option..."}</option>
                    {q.options.map((opt) => (
                      <option key={opt.id} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                )}

                {q.type === "yes_no" && (
                  <div className="flex gap-2">
                    {["Yes", "No"].map((choice) => (
                      <button
                        key={choice}
                        type="button"
                        onClick={() => setAnswer(q.id, choice)}
                        className={cn(
                          "flex-1 rounded-md border py-2 text-[13px] font-medium transition-colors cursor-pointer",
                          val === choice
                            ? "border-[#14B8A6] bg-[#14B8A6]/10 text-[#0F766E] dark:text-[#2DD4BF]"
                            : "border-[var(--border-primary)] hover:bg-[var(--bg-secondary)]"
                        )}
                      >
                        {choice}
                      </button>
                    ))}
                  </div>
                )}

                {q.type === "rating" && (
                  <div className="flex items-center gap-1.5">
                    {Array.from(
                      { length: q.validation?.ratingMax ?? 5 },
                      (_, i) => i + 1
                    ).map((star) => {
                      const active = Number(val ?? 0) >= star;
                      return (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setAnswer(q.id, String(star))}
                          className="rounded p-1.5 hover:bg-[var(--bg-secondary)] cursor-pointer"
                          aria-label={`Rate ${star}`}
                        >
                          <Star
                            className={cn(
                              "h-5 w-5",
                              active
                                ? "fill-[#F59E0B] text-[#F59E0B]"
                                : "text-[var(--text-muted)]"
                            )}
                          />
                        </button>
                      );
                    })}
                  </div>
                )}

                {q.type === "linear_scale" && (() => {
                  const min = q.validation?.scaleMin ?? 1;
                  const max = q.validation?.scaleMax ?? 5;
                  const nums = Array.from({ length: max - min + 1 }, (_, i) => min + i);
                  return (
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        {nums.map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setAnswer(q.id, String(n))}
                            className={cn(
                              "h-9 min-w-[40px] flex-1 rounded-md border text-[13px] font-medium transition-colors cursor-pointer",
                              String(val) === String(n)
                                ? "border-[#14B8A6] bg-[#14B8A6] text-[#090909]"
                                : "border-[var(--border-primary)] hover:bg-[var(--bg-secondary)]"
                            )}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                      {(q.validation?.scaleMinLabel || q.validation?.scaleMaxLabel) && (
                        <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                          <span>{q.validation?.scaleMinLabel ?? ""}</span>
                          <span>{q.validation?.scaleMaxLabel ?? ""}</span>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {q.type === "file_upload" && (
                  <div className="space-y-2">
                    <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-[var(--border-primary)] bg-[var(--bg-secondary)]/40 px-4 py-4 text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]">
                      <Upload className="h-4 w-4" />
                      <span>
                        {uploadingQ === q.id
                          ? "Uploading..."
                          : val
                          ? `Uploaded: ${String(val).split(" (")[0]}`
                          : "Choose file (PDF, PNG, JPG, CSV, DOCX — max 10MB)"}
                      </span>
                      <input
                        type="file"
                        className="hidden"
                        disabled={uploadingQ === q.id}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleFileUpload(q.id, f);
                        }}
                      />
                    </label>
                  </div>
                )}
              </div>

              {error && (
                <div className="mt-2 flex items-center gap-1.5 text-[12px] text-[#EF4444]">
                  <AlertCircle className="h-3.5 w-3.5" />
                  <span>{error}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Optional Respondent Identity + Consent on Last Section */}
      {isLastSection && (
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-4">
          {!allowAnonymous && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
                  Your name
                </label>
                <Input
                  value={respondentName}
                  onChange={(e) => setRespondentName(e.target.value)}
                  placeholder="Optional or researcher requested"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
                  Email address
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

          {/* Review answers before submitting (Section 12) */}
          <div className="border-t border-[var(--border-subtle)] pt-3">
            <button
              type="button"
              onClick={() => setShowReview((v) => !v)}
              className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <ClipboardList className="h-3.5 w-3.5 text-[#14B8A6]" />
              {showReview ? "Hide answer review" : "Review your answers before submitting"}
            </button>
            {showReview && (
              <div className="mt-2.5 space-y-2 rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)]/40 p-3 text-[12px]">
                {questions
                  .filter((q) => visibleQuestionIds.has(q.id) && q.type !== "statement")
                  .map((q) => {
                    const v = answers[q.id];
                    const formatted = Array.isArray(v)
                      ? v.join(", ")
                      : v !== undefined && v !== null && String(v).trim() !== ""
                      ? String(v)
                      : "Not answered";
                    return (
                      <div key={q.id} className="border-b border-[var(--border-subtle)] pb-1.5 last:border-b-0 last:pb-0">
                        <div className="font-medium text-[var(--text-primary)]">{q.title}</div>
                        <div className="text-[var(--text-secondary)] break-words">{formatted}</div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        </div>
      )}

      {!isOnline && (
        <div className="flex items-center gap-2 rounded-md border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3.5 py-2.5 text-[12px] text-[var(--text-primary)]">
          <WifiOff className="h-4 w-4 text-[#F59E0B] shrink-0" />
          <span>You are offline. Your draft answers are saved on this device — submit once reconnected.</span>
        </div>
      )}

      {draftRestored && isOnline && (
        <div className="text-[11px] text-[var(--text-muted)]">
          Draft answers restored automatically from this device.
        </div>
      )}

      {submitError && (
        <div className="flex items-center gap-2 rounded-md border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-[13px] text-[#EF4444]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{submitError}</span>
        </div>
      )}

      {/* Navigation Buttons */}
      <div className="flex items-center justify-between pt-1">
        <div>
          {history.length > 1 && (
            <Button variant="outline" onClick={handlePrevSection}>
              <ArrowLeft className="h-3.5 w-3.5" /> Previous
            </Button>
          )}
        </div>
        {isLastSection ? (
          <Button key="btn-submit" type="submit" loading={submitting}>
            Submit response
          </Button>
        ) : (
          <Button key="btn-next" type="button" onClick={handleNextSection}>
            Continue <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    </form>
  );
}
