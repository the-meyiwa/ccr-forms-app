"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { RESEARCH_TEMPLATES } from "@/lib/db/templates";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/primitives";
import { useToast } from "@/components/providers";
import { ArrowRight, MessageSquare, FileText } from "lucide-react";

export default function TemplatesPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [creatingId, setCreatingId] = useState<string | null>(null);

  async function useTemplate(templateId: string) {
    setCreatingId(templateId);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ template_id: templateId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to create from template");
      toast({
        title: "Template created",
        description: `"${data.project.title}" added to your workspace.`,
        variant: "success",
      });
      router.push(`/projects/${data.project.id}?tab=builder`);
    } catch (err) {
      toast({
        title: "Error",
        description: err instanceof Error ? err.message : "Could not instantiate template.",
        variant: "error",
      });
    } finally {
      setCreatingId(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-5">
      <div className="border-b border-[var(--border-primary)] pb-4">
        <h1 className="text-[24px] font-semibold tracking-tight">Templates</h1>
        <p className="text-[13px] text-[var(--text-secondary)]">
          Pre-structured research frameworks with configured objectives, dimensions, and form questions.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {RESEARCH_TEMPLATES.map((tpl) => (
          <div
            key={tpl.id}
            className="flex flex-col justify-between rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <Badge variant="neutral">{tpl.category}</Badge>
                <Badge variant={tpl.collection_mode === "form_only" ? "neutral" : "teal"}>
                  {tpl.collection_mode === "form_only" ? (
                    <>
                      <FileText className="h-3 w-3" /> Form
                    </>
                  ) : tpl.collection_mode === "conversational_only" ? (
                    <>
                      <MessageSquare className="h-3 w-3" /> Conversational
                    </>
                  ) : (
                    <>
                      <MessageSquare className="h-3 w-3" /> Respondent Choice
                    </>
                  )}
                </Badge>
              </div>
              <h2 className="mt-3 text-[16px] font-semibold">{tpl.name}</h2>
              <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                {tpl.description}
              </p>

              <div className="mt-4 space-y-2 border-t border-[var(--border-subtle)] pt-3">
                <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                  Research dimensions ({tpl.dimensions.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {tpl.dimensions.map((d) => (
                    <span
                      key={d.name}
                      className="rounded bg-[var(--bg-secondary)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]"
                    >
                      {d.name}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-[var(--border-subtle)] pt-3">
              <span className="text-[11px] text-[var(--text-muted)]">
                {tpl.sections.reduce((acc, s) => acc + s.questions.length, 0)} form questions
              </span>
              <Button
                size="sm"
                onClick={() => useTemplate(tpl.id)}
                loading={creatingId === tpl.id}
              >
                Use template <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
