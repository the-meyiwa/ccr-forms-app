"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { User, Building2, FileText, ArrowUpRight, ArrowLeft } from "lucide-react";
import { Badge, EmptyState, Skeleton } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/brand-logo";

interface PublicResearcherPayload {
  researcher: {
    id: string;
    name: string;
    handle: string;
    affiliation: string;
    bio: string;
    research_interests: string;
    created_at: string;
  };
  workspaces: Array<{
    id: string;
    name: string;
    slug: string;
    description: string;
    role: string;
    published_study_count: number;
  }>;
  studies: Array<{
    id: string;
    title: string;
    description: string;
    slug: string;
    collection_mode: string;
    workspace_name: string;
    workspace_slug: string;
  }>;
}

export default function PublicResearcherPage() {
  const params = useParams<{ handle: string }>();
  const [data, setData] = useState<PublicResearcherPayload | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!params?.handle) return;
    fetch(`/api/directory/researchers/${encodeURIComponent(params.handle)}`)
      .then(async (r) => {
        if (!r.ok) {
          setNotFound(true);
          return;
        }
        setData(await r.json());
      })
      .catch(() => setNotFound(true));
  }, [params?.handle]);

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)]">
      <header className="border-b border-[var(--border-primary)]">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link href="/discover" className="inline-flex items-center leading-none">
            <BrandLogo size="sm" />
          </Link>
          <Link href="/discover">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-3.5 w-3.5" /> Directory
            </Button>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 space-y-6">
        {notFound ? (
          <EmptyState
            icon={<User className="h-4 w-4" />}
            title="Researcher not found"
            description="This researcher profile either does not exist or is set to private."
            action={
              <Link href="/discover">
                <Button size="sm">Browse Public Directory</Button>
              </Link>
            }
          />
        ) : !data ? (
          <Skeleton className="h-56 w-full" />
        ) : (
          <>
            <div className="border-b border-[var(--border-primary)] pb-5 space-y-3">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[18px] font-semibold">
                  {data.researcher.name.slice(0, 1).toUpperCase()}
                </div>
                <div>
                  <h1 className="text-[24px] font-semibold tracking-tight leading-tight">
                    {data.researcher.name}
                  </h1>
                  <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-secondary)]">
                    <span className="font-mono">@{data.researcher.handle}</span>
                    {data.researcher.affiliation && (
                      <>
                        <span>·</span>
                        <span>{data.researcher.affiliation}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
              {data.researcher.bio && (
                <p className="max-w-2xl text-[14px] text-[var(--text-secondary)]">
                  {data.researcher.bio}
                </p>
              )}
              {data.researcher.research_interests && (
                <div className="flex flex-wrap gap-1.5">
                  {data.researcher.research_interests
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean)
                    .map((tag) => (
                      <Badge key={tag} variant="neutral">
                        {tag}
                      </Badge>
                    ))}
                </div>
              )}
            </div>

            <section className="space-y-3">
              <h2 className="text-[15px] font-semibold flex items-center gap-2">
                <Building2 className="h-4 w-4" /> Public Workspaces ({data.workspaces.length})
              </h2>
              {data.workspaces.length === 0 ? (
                <div className="rounded-md border border-[var(--border-primary)] p-4 text-[13px] text-[var(--text-muted)]">
                  No public workspaces listed yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {data.workspaces.map((ws) => (
                    <Link
                      key={ws.id}
                      href={`/w/${ws.slug}`}
                      className="group rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4 hover:border-[#14B8A6] transition-colors space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-semibold text-[14px] group-hover:underline">
                          {ws.name}
                        </div>
                        <Badge variant="neutral">{ws.role}</Badge>
                      </div>
                      {ws.description && (
                        <p className="text-[12px] text-[var(--text-secondary)] line-clamp-2">
                          {ws.description}
                        </p>
                      )}
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {ws.published_study_count} published stud
                        {ws.published_study_count === 1 ? "y" : "ies"}
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            <section className="space-y-3">
              <h2 className="text-[15px] font-semibold flex items-center gap-2">
                <FileText className="h-4 w-4 text-[#14B8A6]" /> Published Studies ({data.studies.length})
              </h2>
              {data.studies.length === 0 ? (
                <div className="rounded-md border border-[var(--border-primary)] p-4 text-[13px] text-[var(--text-muted)]">
                  No published studies yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {data.studies.map((s) => (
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
                      <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                        <Badge variant={s.collection_mode === "form_only" ? "neutral" : "teal"}>
                          {s.collection_mode.replace(/_/g, " ")}
                        </Badge>
                        <span>in {s.workspace_name}</span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
