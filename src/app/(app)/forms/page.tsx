"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Search,
  Copy,
  Trash2,
  ExternalLink,
  Link2,
  FileText,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form-controls";
import { Badge, EmptyState, Skeleton } from "@/components/ui/primitives";
import { useToast } from "@/components/providers";
import { formatRelativeTime } from "@/lib/utils";
import type { Project } from "@/types/domain";

export default function AllFormsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const { data: allProjects = [], isLoading } = useQuery<Project[]>({
    queryKey: ["projects"],
    queryFn: async () => {
      const res = await fetch("/api/projects");
      if (!res.ok) throw new Error("Failed to load forms");
      const json = await res.json();
      return (json.projects ?? []) as Project[];
    },
    staleTime: 30_000,
  });

  const loading = isLoading && allProjects.length === 0;

  // Instant 0ms local search & status filtering on cached workspace project list
  const projects = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allProjects.filter((p) => {
      if (statusFilter !== "all" && p.status !== statusFilter) return false;
      if (q) {
        return (
          p.title.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          (p.folder_name?.toLowerCase().includes(q) ?? false)
        );
      }
      return true;
    });
  }, [allProjects, query, statusFilter]);

  async function handleDuplicate(id: string) {
    const res = await fetch(`/api/projects/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "duplicate" }),
    });
    if (res.ok) {
      toast({ title: "Project duplicated", variant: "success" });
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    } else {
      toast({ title: "Could not duplicate project", variant: "error" });
    }
  }

  async function handleDelete(project: Project) {
    if (!window.confirm(`Delete "${project.title}" and all its submissions? This cannot be undone.`)) {
      return;
    }
    const res = await fetch(`/api/projects/${project.id}`, { method: "DELETE" });
    if (res.ok) {
      toast({ title: "Project deleted", variant: "success" });
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    } else {
      toast({ title: "Deletion failed", variant: "error" });
    }
  }

  async function handleCreateBlank() {
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "New Research Form", collection_mode: "form_only" }),
    });
    const data = await res.json();
    if (res.ok) {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      router.push(`/projects/${data.project.id}?tab=builder`);
    }
  }

  function copyLink(slug: string) {
    const url = `${window.location.origin}/c/${slug}`;
    navigator.clipboard.writeText(url);
    toast({ title: "Public link copied", description: url, variant: "success" });
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[var(--border-primary)] pb-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight">All Forms</h1>
          <p className="text-[13px] text-[var(--text-secondary)]">
            Manage traditional forms, conversational studies, and mixed-mode research projects.
          </p>
        </div>
        <Button size="sm" onClick={handleCreateBlank}>
          <Plus className="h-3.5 w-3.5" /> New Form
        </Button>
      </div>

      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search projects by title, description, or folder..."
            className="pl-8"
          />
        </div>
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="sm:w-44"
          aria-label="Filter by status"
        >
          <option value="all">All statuses</option>
          <option value="published">Published</option>
          <option value="draft">Draft</option>
          <option value="closed">Closed</option>
          <option value="archived">Archived</option>
        </Select>
      </div>

      {loading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14 w-full rounded-md" />
          ))}
        </div>
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-4 w-4" />}
          title="No forms found"
          description="Create a new project or adjust your search filter."
          action={
            <Button size="sm" onClick={handleCreateBlank}>
              Create your first form
            </Button>
          }
        />
      ) : (
        <>
          {/* Mobile Card Layout */}
          <div className="space-y-2.5 md:hidden">
            {projects.map((p) => (
              <div
                key={p.id}
                className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      href={`/projects/${p.id}`}
                      className="font-semibold text-[14px] hover:underline break-words"
                    >
                      {p.title}
                    </Link>
                    {p.description && (
                      <p className="mt-0.5 text-[12px] text-[var(--text-secondary)] line-clamp-2">
                        {p.description}
                      </p>
                    )}
                  </div>
                  <Badge
                    variant={
                      p.status === "published"
                        ? "green"
                        : p.status === "closed"
                        ? "red"
                        : "neutral"
                    }
                  >
                    {p.status}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-secondary)]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={p.collection_mode === "form_only" ? "neutral" : "teal"}>
                      {p.collection_mode === "form_only"
                        ? "Form"
                        : p.collection_mode === "conversational_only"
                        ? "Conversational"
                        : "Respondent Choice"}
                    </Badge>
                    <span className="font-mono">{p.response_count ?? 0} resp.</span>
                    <span>· {formatRelativeTime(p.updated_at)}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    {p.status === "published" && (
                      <>
                        <button
                          type="button"
                          onClick={() => copyLink(p.slug)}
                          className="rounded p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                          aria-label="Copy public link"
                        >
                          <Link2 className="h-4 w-4" />
                        </button>
                        <Link
                          href={`/c/${p.slug}`}
                          target="_blank"
                          className="rounded p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                          aria-label="Open public link"
                        >
                          <ExternalLink className="h-4 w-4" />
                        </Link>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDuplicate(p.id)}
                      className="rounded p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      aria-label="Duplicate project"
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(p)}
                      className="rounded p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[#EF4444] cursor-pointer"
                      aria-label="Delete project"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table Layout */}
          <div className="hidden md:block overflow-x-auto rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]/50 text-[11px] font-medium uppercase tracking-wider text-[var(--text-secondary)]">
                <th className="px-4 py-2.5">Project</th>
                <th className="px-4 py-2.5">Mode</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Responses</th>
                <th className="px-4 py-2.5">Updated</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-[13px]">
              {projects.map((p) => (
                <tr key={p.id} className="hover:bg-[var(--bg-secondary)]/50">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Link
                        href={`/projects/${p.id}`}
                        className="font-medium hover:underline"
                      >
                        {p.title}
                      </Link>
                      {p.is_demo && <Badge variant="amber">Sample</Badge>}
                    </div>
                    <div className="mt-0.5 text-[12px] text-[var(--text-secondary)] line-clamp-1">
                      {p.description || "No description"}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={p.collection_mode === "form_only" ? "neutral" : "teal"}>
                      {p.collection_mode === "form_only"
                        ? "Form"
                        : p.collection_mode === "conversational_only"
                        ? "Conversational"
                        : "Respondent Choice"}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    <Badge
                      variant={
                        p.status === "published"
                          ? "green"
                          : p.status === "closed"
                          ? "red"
                          : "neutral"
                      }
                    >
                      {p.status}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-[12px]">
                    {p.response_count ?? 0}
                  </td>
                  <td className="px-4 py-3 text-[12px] text-[var(--text-secondary)]">
                    {formatRelativeTime(p.updated_at)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      {p.status === "published" && (
                        <>
                          <button
                            type="button"
                            onClick={() => copyLink(p.slug)}
                            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                            title="Copy public collection URL"
                          >
                            <Link2 className="h-3.5 w-3.5" />
                          </button>
                          <Link
                            href={`/c/${p.slug}`}
                            target="_blank"
                            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                            title="Open public page"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Link>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDuplicate(p.id)}
                        className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                        title="Duplicate project"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(p)}
                        className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[#EF4444] cursor-pointer"
                        title="Delete project"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </div>
  );
}
