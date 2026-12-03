"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Building2, Users, FileText, ArrowUpRight, ArrowLeft } from "lucide-react";
import { Badge, EmptyState, Skeleton } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/brand-logo";

interface PublicWorkspacePayload {
  workspace: {
    id: string;
    name: string;
    slug: string;
    description: string;
    created_at: string;
  };
  members: Array<{
    id: string;
    name: string;
    handle: string;
    affiliation: string;
    role: string;
  }>;
  studies: Array<{
    id: string;
    title: string;
    description: string;
    slug: string;
    collection_mode: string;
    published_at: string | null;
  }>;
}

export default function PublicWorkspacePage() {
  const params = useParams<{ slug: string }>();
  const [data, setData] = useState<PublicWorkspacePayload | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!params?.slug) return;
    fetch(`/api/directory/workspaces/${encodeURIComponent(params.slug)}`)
      .then(async (r) => {
        if (!r.ok) {
          setNotFound(true);
          return;
        }
        setData(await r.json());
      })
      .catch(() => setNotFound(true));
  }, [params?.slug]);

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
            icon={<Building2 className="h-4 w-4" />}
            title="Workspace not found"
            description="This workspace either does not exist or is set to private."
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
            <div className="border-b border-[var(--border-primary)] pb-5 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="neutral">Public Workspace</Badge>
                <span className="font-mono text-[12px] text-[var(--text-muted)]">
                  /w/{data.workspace.slug}
                </span>
              </div>
              <h1 className="text-[26px] font-semibold tracking-tight">
                {data.workspace.name}
              </h1>
              {data.workspace.description && (
                <p className="max-w-2xl text-[14px] text-[var(--text-secondary)]">
                  {data.workspace.description}
                </p>
              )}
            </div>

            <section className="space-y-3">
              <h2 className="text-[15px] font-semibold flex items-center gap-2">
                <FileText className="h-4 w-4 text-[#14B8A6]" /> Published Studies ({data.studies.length})
              </h2>
              {data.studies.length === 0 ? (
                <div className="rounded-md border border-[var(--border-primary)] p-5 text-[13px] text-[var(--text-muted)]">
                  No published studies are currently accepting public responses in this workspace.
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
                      {s.description && (
                        <p className="text-[12px] text-[var(--text-secondary)] line-clamp-2">
                          {s.description}
                        </p>
                      )}
                      <Badge variant={s.collection_mode === "form_only" ? "neutral" : "teal"}>
                        {s.collection_mode === "form_only"
                          ? "Structured Form"
                          : s.collection_mode === "conversational_only"
                          ? "Conversational AI Interview"
                          : "Form + AI Choice"}
                      </Badge>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            <section className="space-y-3">
              <h2 className="text-[15px] font-semibold flex items-center gap-2">
                <Users className="h-4 w-4" /> Public Researchers ({data.members.length})
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
                {data.members.map((m) => (
                  <Link
                    key={m.id}
                    href={`/r/${m.handle}`}
                    className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-3.5 hover:border-[#14B8A6] transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-medium text-[13px] truncate">{m.name}</div>
                      <Badge variant="neutral">{m.role}</Badge>
                    </div>
                    <div className="font-mono text-[11px] text-[var(--text-muted)]">
                      @{m.handle}
                    </div>
                    {m.affiliation && (
                      <div className="mt-1 text-[12px] text-[var(--text-secondary)] truncate">
                        {m.affiliation}
                      </div>
                    )}
                  </Link>
                ))}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
