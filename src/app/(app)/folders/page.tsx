"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { FolderOpen, FileText } from "lucide-react";
import { Badge, EmptyState, Skeleton } from "@/components/ui/primitives";
import { formatRelativeTime } from "@/lib/utils";
import type { Project } from "@/types/domain";

export default function FoldersPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/projects")
      .then((r) => r.json())
      .then((data) => setProjects(data.projects ?? []))
      .finally(() => setLoading(false));
  }, []);

  const grouped = projects.reduce<Record<string, Project[]>>((acc, p) => {
    const key = p.folder_name?.trim() || "Uncategorized";
    acc[key] = acc[key] ?? [];
    acc[key].push(p);
    return acc;
  }, {});

  const folderNames = Object.keys(grouped).sort();

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-5">
      <div className="border-b border-[var(--border-primary)] pb-4">
        <h1 className="text-[24px] font-semibold tracking-tight">Folders</h1>
        <p className="text-[13px] text-[var(--text-secondary)]">
          Research projects grouped by study area or department folder. Assign folders inside any project&apos;s Settings tab.
        </p>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : folderNames.length === 0 ? (
        <EmptyState
          icon={<FolderOpen className="h-4 w-4" />}
          title="No folders yet"
          description="Create projects and assign folder names to organize studies."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {folderNames.map((folder) => (
            <div
              key={folder}
              className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)]"
            >
              <div className="flex items-center justify-between border-b border-[var(--border-primary)] px-4 py-3">
                <div className="flex items-center gap-2">
                  <FolderOpen className="h-4 w-4 text-[var(--text-secondary)]" />
                  <h2 className="text-[14px] font-semibold">{folder}</h2>
                </div>
                <Badge variant="neutral">
                  {grouped[folder].length} project{grouped[folder].length === 1 ? "" : "s"}
                </Badge>
              </div>
              <div className="divide-y divide-[var(--border-subtle)]">
                {grouped[folder].map((p) => (
                  <Link
                    key={p.id}
                    href={`/projects/${p.id}`}
                    className="flex items-center justify-between px-4 py-2.5 text-[13px] hover:bg-[var(--bg-secondary)]/60"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                      <span className="truncate font-medium">{p.title}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 text-[11px] text-[var(--text-secondary)]">
                      <span>{p.response_count ?? 0} resp</span>
                      <span>·</span>
                      <span>{formatRelativeTime(p.updated_at)}</span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
