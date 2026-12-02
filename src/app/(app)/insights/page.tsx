"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Lightbulb, ArrowUpRight } from "lucide-react";
import { Badge, EmptyState, Skeleton } from "@/components/ui/primitives";
import { formatRelativeTime } from "@/lib/utils";

interface WorkspaceInsightsData {
  projectSummaries: Array<{
    id: string;
    title: string;
    status: string;
    responses: number;
    themes: number;
    insights: number;
  }>;
  insights: Array<{
    id: string;
    project_id: string;
    project_title: string;
    category: string;
    title: string;
    description: string;
    confidence_level: string;
    is_verified: boolean;
    created_at: string;
  }>;
}

export default function InsightsHubPage() {
  const [data, setData] = useState<WorkspaceInsightsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/workspace?view=insights")
      .then((r) => r.json())
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-6">
      <div className="border-b border-[var(--border-primary)] pb-4">
        <h1 className="text-[24px] font-semibold tracking-tight">Insights</h1>
        <p className="text-[13px] text-[var(--text-secondary)]">
          Research intelligence summary across workspace projects. Open any project for thematic editing, statistics, and verbatim evidence inspection.
        </p>
      </div>

      {loading || !data ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {data.projectSummaries.map((p) => (
              <Link
                key={p.id}
                href={`/projects/${p.id}?tab=insights`}
                className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4 hover:border-[#14B8A6] transition-colors space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="text-[14px] font-semibold leading-snug">{p.title}</div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  <Badge variant="neutral">{p.responses} responses</Badge>
                  <Badge variant="teal">{p.themes} themes</Badge>
                  <Badge variant="blue">{p.insights} insights</Badge>
                </div>
              </Link>
            ))}
          </div>

          <section className="space-y-3">
            <h2 className="text-[15px] font-semibold">Latest Evidence-Linked Findings</h2>
            {data.insights.length === 0 ? (
              <EmptyState
                icon={<Lightbulb className="h-4 w-4" />}
                title="No processed insights yet"
                description="Open a project with collected submissions and run Response Processing."
              />
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
                {data.insights.map((ins) => (
                  <Link
                    key={ins.id}
                    href={`/projects/${ins.project_id}?tab=insights`}
                    className="block px-4 py-3.5 hover:bg-[var(--bg-secondary)]/50 transition-colors"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={
                            ins.category === "explicit_statement" ||
                            ins.category === "reported_finding"
                              ? "green"
                              : ins.category === "clarified_statement"
                              ? "teal"
                              : ins.category === "observed_pattern"
                              ? "blue"
                              : ins.category === "ai_interpretation"
                              ? "amber"
                              : "neutral"
                          }
                        >
                          {(ins.category === "reported_finding"
                            ? "explicit_statement"
                            : ins.category
                          ).replace(/_/g, " ")}
                        </Badge>
                        <span className="text-[12px] text-[var(--text-secondary)]">
                          {ins.project_title}
                        </span>
                      </div>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {formatRelativeTime(ins.created_at)}
                      </span>
                    </div>
                    <div className="mt-1.5 text-[14px] font-medium">{ins.title}</div>
                    <p className="mt-0.5 text-[12px] text-[var(--text-secondary)] line-clamp-2">
                      {ins.description}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
