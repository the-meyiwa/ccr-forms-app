"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { FileBarChart2, ArrowUpRight, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, EmptyState, Skeleton } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/utils";

interface WorkspaceReport {
  id: string;
  project_id: string;
  project_title: string;
  title: string;
  status: string;
  version: number;
  generated_by: string;
  updated_at: string;
}

export default function ReportsHubPage() {
  const [reports, setReports] = useState<WorkspaceReport[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/workspace?view=reports")
      .then((r) => r.json())
      .then((j) => setReports(j.reports ?? []))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-5">
      <div className="border-b border-[var(--border-primary)] pb-4">
        <h1 className="text-[24px] font-semibold tracking-tight">Reports</h1>
        <p className="text-[13px] text-[var(--text-secondary)]">
          All generated 13-section synthesis reports across your workspace projects.
        </p>
      </div>

      {loading ? (
        <Skeleton className="h-48 w-full" />
      ) : reports.length === 0 ? (
        <EmptyState
          icon={<FileBarChart2 className="h-4 w-4" />}
          title="No reports yet"
          description="Open any project's Reports tab or ask the Research Assistant to generate a structured research report."
          action={
            <Link href="/forms">
              <Button size="sm">Browse projects</Button>
            </Link>
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]/50 text-[11px] font-medium uppercase tracking-wider text-[var(--text-secondary)]">
                <th className="px-4 py-2.5">Report title</th>
                <th className="px-4 py-2.5">Project</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Version</th>
                <th className="px-4 py-2.5">Updated</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-[13px]">
              {reports.map((r) => (
                <tr key={r.id} className="hover:bg-[var(--bg-secondary)]/50">
                  <td className="px-4 py-3 font-medium">
                    <Link
                      href={`/projects/${r.project_id}?tab=reports`}
                      className="hover:underline"
                    >
                      {r.title}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-[12px] text-[var(--text-secondary)]">
                    {r.project_title}
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={r.status === "final" ? "green" : "amber"}>
                      {r.status}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 font-mono text-[12px]">v{r.version}</td>
                  <td className="px-4 py-3 text-[12px] text-[var(--text-secondary)]">
                    {formatDateTime(r.updated_at)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <a
                        href={`/api/projects/${r.project_id}/submissions?format=csv`}
                        download
                      >
                        <Button variant="ghost" size="xs">
                          <Download className="h-3.5 w-3.5" /> CSV
                        </Button>
                      </a>
                      <Link href={`/projects/${r.project_id}?tab=reports`}>
                        <Button variant="outline" size="xs">
                          Open <ArrowUpRight className="h-3 w-3" />
                        </Button>
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
