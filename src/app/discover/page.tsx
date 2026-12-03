"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  Search,
  Building2,
  User,
  FileText,
  ArrowUpRight,
  Sun,
  Moon,
  Globe,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { Badge, EmptyState, Skeleton } from "@/components/ui/primitives";
import { BrandLogo } from "@/components/brand-logo";
import { useTheme } from "@/components/providers";
import { cn } from "@/lib/utils";

interface DirectoryResponse {
  query: string;
  workspaces: Array<{
    id: string;
    name: string;
    slug: string;
    description: string;
    member_count: number;
    published_study_count: number;
    created_at: string;
  }>;
  researchers: Array<{
    id: string;
    name: string;
    handle: string;
    affiliation: string;
    bio: string;
    research_interests: string;
    public_workspace_count: number;
    published_study_count: number;
  }>;
  studies: Array<{
    id: string;
    title: string;
    description: string;
    slug: string;
    collection_mode: string;
    published_at: string | null;
    workspace_name: string;
    workspace_slug: string;
  }>;
}

export default function DiscoverDirectoryPage() {
  const { theme, toggleTheme } = useTheme();
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [tab, setTab] = useState<"all" | "workspaces" | "researchers" | "studies">("all");
  const [authenticated, setAuthenticated] = useState(false);

  useEffect(() => {
    fetch("/api/auth")
      .then((r) => r.json())
      .then((d) => setAuthenticated(Boolean(d.authenticated)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 150);
    return () => clearTimeout(timer);
  }, [query]);

  const { data, isLoading } = useQuery<DirectoryResponse>({
    queryKey: ["directory", debouncedQuery, tab],
    queryFn: async () => {
      const params = new URLSearchParams({ type: tab });
      if (debouncedQuery) params.set("q", debouncedQuery);
      const res = await fetch(`/api/directory?${params.toString()}`);
      if (!res.ok) throw new Error("Failed to load directory");
      return (await res.json()) as DirectoryResponse;
    },
    placeholderData: (prev) => prev,
    staleTime: 30_000,
  });

  const loading = isLoading && !data;

  const totalCount =
    (data?.workspaces.length ?? 0) +
    (data?.researchers.length ?? 0) +
    (data?.studies.length ?? 0);

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] flex flex-col">
      <header className="border-b border-[var(--border-primary)]">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href={authenticated ? "/dashboard" : "/"} className="inline-flex items-center leading-none">
            <BrandLogo size="md" />
          </Link>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            {authenticated ? (
              <Link href="/dashboard">
                <Button size="sm">Dashboard</Button>
              </Link>
            ) : (
              <>
                <Link href="/">
                  <Button variant="ghost" size="sm">
                    Sign in
                  </Button>
                </Link>
                <Link href="/auth/signup">
                  <Button size="sm">Create account</Button>
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 space-y-6">
        <div className="space-y-2 border-b border-[var(--border-primary)] pb-5">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            <Globe className="h-3.5 w-3.5 text-[#14B8A6]" /> Public Research Directory
          </div>
          <h1 className="text-[26px] font-semibold tracking-tight">
            Discover Workspaces, Researchers & Published Studies
          </h1>
          <p className="max-w-2xl text-[13px] text-[var(--text-secondary)]">
            Search publicly discoverable CCR Forms workspaces, researcher profiles, and live studies accepting responses. Private workspaces, drafts, and respondent data are never exposed.
          </p>
        </div>

        {/* Search & Filter Tabs */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-xl">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by workspace, researcher name, @handle, affiliation, or topic..."
              className="pl-9"
            />
          </div>
          <div className="inline-flex flex-wrap items-center gap-1 rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)]/50 p-0.5 min-h-[36px]">
            {(
              [
                ["all", "All"],
                ["workspaces", "Workspaces"],
                ["researchers", "Researchers"],
                ["studies", "Published Studies"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={cn(
                  "h-7 rounded-[5px] px-2.5 text-[12px] font-medium transition-colors duration-[140ms] cursor-pointer",
                  tab === id
                    ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-xs"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-32 w-full rounded-md" />
            ))}
          </div>
        ) : totalCount === 0 ? (
          <EmptyState
            icon={<Globe className="h-4 w-4" />}
            title="No public matches found"
            description={
              query
                ? `No public workspaces, researchers, or published studies matched "${query}".`
                : "Public workspaces, researcher profiles, and published studies will appear here as researchers opt in."
            }
          />
        ) : (
          <div className="space-y-8">
            {/* Public Workspaces */}
            {(tab === "all" || tab === "workspaces") && (data?.workspaces.length ?? 0) > 0 && (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-[15px] font-semibold flex items-center gap-2">
                    <Building2 className="h-4 w-4" /> Public Workspaces ({data!.workspaces.length})
                  </h2>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {data!.workspaces.map((ws) => (
                    <Link
                      key={ws.id}
                      href={`/w/${ws.slug}`}
                      className="group rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4 hover:border-[#14B8A6] transition-colors space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[14px] font-semibold group-hover:underline truncate">
                            {ws.name}
                          </div>
                          <div className="font-mono text-[11px] text-[var(--text-muted)]">
                            /w/{ws.slug}
                          </div>
                        </div>
                        <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                      </div>
                      {ws.description && (
                        <p className="text-[12px] text-[var(--text-secondary)] line-clamp-2">
                          {ws.description}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <Badge variant="neutral">
                          {ws.member_count} researcher{ws.member_count === 1 ? "" : "s"}
                        </Badge>
                        <Badge variant="teal">
                          {ws.published_study_count} published stud
                          {ws.published_study_count === 1 ? "y" : "ies"}
                        </Badge>
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {/* Public Researchers */}
            {(tab === "all" || tab === "researchers") && (data?.researchers.length ?? 0) > 0 && (
              <section className="space-y-3">
                <h2 className="text-[15px] font-semibold flex items-center gap-2">
                  <User className="h-4 w-4" /> Researchers ({data!.researchers.length})
                </h2>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {data!.researchers.map((r) => (
                    <Link
                      key={r.id}
                      href={`/r/${r.handle}`}
                      className="group rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4 hover:border-[#14B8A6] transition-colors space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[12px] font-semibold">
                            {r.name.slice(0, 1).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="text-[14px] font-semibold truncate group-hover:underline">
                              {r.name}
                            </div>
                            <div className="font-mono text-[11px] text-[var(--text-muted)] truncate">
                              @{r.handle}
                            </div>
                          </div>
                        </div>
                        <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                      </div>
                      {r.affiliation && (
                        <div className="text-[12px] text-[var(--text-secondary)] truncate">
                          {r.affiliation}
                        </div>
                      )}
                      {r.research_interests && (
                        <p className="text-[11px] text-[var(--text-muted)] line-clamp-2">
                          {r.research_interests}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <Badge variant="neutral">
                          {r.public_workspace_count} workspace
                          {r.public_workspace_count === 1 ? "" : "s"}
                        </Badge>
                        {r.published_study_count > 0 && (
                          <Badge variant="teal">
                            {r.published_study_count} stud
                            {r.published_study_count === 1 ? "y" : "ies"}
                          </Badge>
                        )}
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {/* Published Studies */}
            {(tab === "all" || tab === "studies") && (data?.studies.length ?? 0) > 0 && (
              <section className="space-y-3">
                <h2 className="text-[15px] font-semibold flex items-center gap-2">
                  <FileText className="h-4 w-4 text-[#14B8A6]" /> Open Published Studies ({data!.studies.length})
                </h2>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {data!.studies.map((s) => (
                    <Link
                      key={s.id}
                      href={`/c/${s.slug}`}
                      className="group rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4 hover:border-[#14B8A6] transition-colors space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-[14px] font-semibold group-hover:underline">
                          {s.title}
                        </div>
                        <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                      </div>
                      {s.description && (
                        <p className="text-[12px] text-[var(--text-secondary)] line-clamp-2">
                          {s.description}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <Badge variant={s.collection_mode === "form_only" ? "neutral" : "teal"}>
                          {s.collection_mode === "form_only"
                            ? "Form"
                            : s.collection_mode === "conversational_only"
                            ? "AI Interview"
                            : "Form + AI Choice"}
                        </Badge>
                        <span className="text-[11px] text-[var(--text-muted)]">
                          by {s.workspace_name}
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
