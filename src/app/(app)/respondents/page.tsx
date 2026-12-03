"use client";

import React, { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, Users, Trash2, ShieldCheck } from "lucide-react";
import { Input, Select } from "@/components/ui/form-controls";
import { Badge, EmptyState, Skeleton } from "@/components/ui/primitives";
import { useToast } from "@/components/providers";
import { formatDateTime } from "@/lib/utils";
import type { Respondent } from "@/types/domain";

export default function RespondentsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");

  const { data: respondents = [], isLoading } = useQuery<Respondent[]>({
    queryKey: ["workspace", "respondents"],
    queryFn: async () => {
      const res = await fetch("/api/workspace?view=respondents");
      if (!res.ok) throw new Error("Failed to load respondents");
      const j = await res.json();
      return (j.respondents ?? []) as Respondent[];
    },
    staleTime: 30_000,
  });

  const loading = isLoading && respondents.length === 0;

  async function handleDelete(r: Respondent) {
    if (
      !window.confirm(
        `Delete respondent ${r.anonymous_code} and all linked submissions for privacy/data deletion compliance?`
      )
    ) {
      return;
    }
    const res = await fetch("/api/workspace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete_respondent", respondentId: r.id }),
    });
    if (res.ok) {
      toast({ title: "Respondent data deleted", variant: "success" });
      queryClient.invalidateQueries({ queryKey: ["workspace", "respondents"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    }
  }

  const filtered = useMemo(
    () =>
      respondents.filter((r) => {
        if (typeFilter === "anonymous" && !r.is_anonymous) return false;
        if (typeFilter === "identified" && r.is_anonymous) return false;
        if (search.trim()) {
          const q = search.toLowerCase();
          return (
            r.anonymous_code.toLowerCase().includes(q) ||
            (r.display_name?.toLowerCase().includes(q) ?? false) ||
            (r.email?.toLowerCase().includes(q) ?? false)
          );
        }
        return true;
      }),
    [respondents, typeFilter, search]
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-5">
      <div className="border-b border-[var(--border-primary)] pb-4">
        <h1 className="text-[24px] font-semibold tracking-tight">
          Contacts & Respondents
        </h1>
        <p className="text-[13px] text-[var(--text-secondary)]">
          Anonymous participant records, consent timestamps, and submission history. Anonymous respondents never expose hidden identifying metadata.
        </p>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search respondent code, name, or email..."
            className="pl-8"
          />
        </div>
        <Select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="sm:w-44"
          aria-label="Filter by anonymity"
        >
          <option value="all">All respondents</option>
          <option value="anonymous">Anonymous only</option>
          <option value="identified">Identified only</option>
        </Select>
      </div>

      {loading ? (
        <Skeleton className="h-52 w-full" />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Users className="h-4 w-4" />}
          title="No respondents found"
          description="Participant records appear automatically as form or conversational submissions are collected."
        />
      ) : (
        <>
          {/* Mobile Card View */}
          <div className="space-y-2.5 md:hidden">
            {filtered.map((r) => (
              <div
                key={r.id}
                className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-3.5 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-[13px] font-semibold">
                      {r.anonymous_code}
                    </div>
                    {!r.is_anonymous && (
                      <div className="text-[12px] text-[var(--text-secondary)] break-all">
                        {r.display_name ?? "Identified"} {r.email ? `· ${r.email}` : ""}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(r)}
                    className="rounded p-2 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[#EF4444] cursor-pointer"
                    aria-label={`Delete respondent ${r.anonymous_code}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <Badge variant="neutral">
                    {r.is_anonymous ? "Anonymous" : "Pseudonymous / Identified"}
                  </Badge>
                  {r.consent_given ? (
                    <Badge variant="green">
                      <ShieldCheck className="h-3 w-3" /> Consented
                    </Badge>
                  ) : (
                    <Badge variant="amber">No consent</Badge>
                  )}
                  <span className="font-mono text-[var(--text-secondary)]">
                    {r.submission_count ?? 0} submission(s)
                  </span>
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Last activity: {formatDateTime(r.last_submission_at ?? r.created_at)}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]/50 text-[11px] font-medium uppercase tracking-wider text-[var(--text-secondary)]">
                <th className="px-4 py-2.5">Identifier</th>
                <th className="px-4 py-2.5">Identity</th>
                <th className="px-4 py-2.5">Consent</th>
                <th className="px-4 py-2.5 text-right">Submissions</th>
                <th className="px-4 py-2.5">Last activity</th>
                <th className="px-4 py-2.5 text-right">Delete data</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-[13px]">
              {filtered.map((r) => (
                <tr key={r.id} className="hover:bg-[var(--bg-secondary)]/50">
                  <td className="px-4 py-2.5 font-mono text-[12px] font-medium">
                    {r.anonymous_code}
                  </td>
                  <td className="px-4 py-2.5">
                    {r.is_anonymous ? (
                      <Badge variant="neutral">Anonymous</Badge>
                    ) : (
                      <div className="text-[12px]">
                        <div className="font-medium">{r.display_name ?? "Identified"}</div>
                        <div className="text-[var(--text-muted)]">{r.email}</div>
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    {r.consent_given ? (
                      <Badge variant="green">
                        <ShieldCheck className="h-3 w-3" /> Consented
                      </Badge>
                    ) : (
                      <Badge variant="amber">Not recorded</Badge>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-[12px]">
                    {r.submission_count ?? 0}
                  </td>
                  <td className="px-4 py-2.5 text-[12px] text-[var(--text-secondary)]">
                    {formatDateTime(r.last_submission_at ?? r.created_at)}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => handleDelete(r)}
                      className="rounded p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[#EF4444] cursor-pointer"
                      title="Delete respondent data"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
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
