"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FileText,
  MessageSquare,
  Sparkles,
  LayoutTemplate,
  ArrowUpRight,
  ExternalLink,
  Plus,
  Activity,
  CheckCircle2,
  Database,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Badge, EmptyState, Skeleton } from "@/components/ui/primitives";
import { Switch } from "@/components/ui/form-controls";
import { useTheme, useToast } from "@/components/providers";
import { formatRelativeTime } from "@/lib/utils";

interface DashboardData {
  metrics: {
    totalForms: number;
    activeProjects: number;
    demoProjects: number;
    totalResponses: number;
    completedResponses: number;
    completionRate: number;
    conversationalResponses: number;
    formResponses: number;
    demoResponses: number;
  };
  trend: Array<{
    day: string;
    count: number;
    form: number;
    conversational: number;
  }>;
  recentProjects: Array<{
    id: string;
    title: string;
    slug: string;
    folder_name: string | null;
    status: string;
    collection_mode: string;
    default_interface: string;
    is_demo: boolean;
    response_count: number;
    updated_at: string;
  }>;
  recentActivity: Array<{
    id: string;
    action: string;
    entity_type: string;
    entity_id: string | null;
    user_name: string;
    metadata: Record<string, unknown>;
    created_at: string;
  }>;
}

const MODE_LABELS: Record<string, string> = {
  form_only: "Form only",
  conversational_only: "Conversational",
  both: "Form + AI Choice",
};

function formatActivityLabel(item: DashboardData["recentActivity"][number]): string {
  const title = typeof item.metadata?.title === "string" ? item.metadata.title : null;
  const project = typeof item.metadata?.project === "string" ? item.metadata.project : null;
  switch (item.action) {
    case "project.published":
      return `Published "${title ?? "project"}"`;
    case "project.created":
      return `Created "${title ?? "project"}"`;
    case "project.updated":
      return `Updated "${title ?? "project"}"`;
    case "submission.received":
      return `New ${item.metadata?.mode ?? ""} submission on "${project ?? "project"}"`;
    case "insights.processed":
      return `Processed ${item.metadata?.themes ?? 0} themes & ${item.metadata?.insights ?? 0} insights`;
    case "report.generated":
      return `Generated report "${title ?? "Research Report"}"`;
    default:
      return item.action.replace(/\./g, " ");
  }
}

export default function DashboardPage() {
  const router = useRouter();
  const { theme } = useTheme();
  const { toast } = useToast();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [includeDemo, setIncludeDemo] = useState(true);
  const [quickCreating, setQuickCreating] = useState<string | null>(null);

  const load = useCallback(async (withDemo: boolean) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/dashboard?includeDemo=${withDemo}`);
      if (!res.ok) throw new Error("Failed to load dashboard");
      const json = (await res.json()) as DashboardData;
      setData(json);
    } catch {
      toast({ title: "Could not load dashboard metrics", variant: "error" });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load(includeDemo);
  }, [includeDemo, load]);

  async function quickCreate(mode: "form_only" | "conversational_only") {
    setQuickCreating(mode);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title:
            mode === "form_only"
              ? "Untitled Research Form"
              : "Untitled Conversational Study",
          collection_mode: mode,
          default_interface: mode === "conversational_only" ? "conversational" : "form",
        }),
      });
      const created = await res.json();
      if (!res.ok) throw new Error(created.error ?? "Failed");
      router.push(`/projects/${created.project.id}?tab=builder`);
    } catch (err) {
      toast({
        title: "Creation failed",
        description: err instanceof Error ? err.message : "Try again",
        variant: "error",
      });
    } finally {
      setQuickCreating(null);
    }
  }

  const gridStroke = theme === "dark" ? "#262626" : "#EAEAEA";
  const axisColor = theme === "dark" ? "#A1A1AA" : "#737373";
  const tooltipBg = theme === "dark" ? "#141414" : "#FFFFFF";
  const tooltipBorder = theme === "dark" ? "#292929" : "#E5E5E5";

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[var(--border-primary)] pb-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight">Overview</h1>
          <p className="text-[13px] text-[var(--text-secondary)]">
            Workspace collection activity, active research projects, and response metrics.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {data && (data.metrics.demoProjects > 0 || data.metrics.demoResponses > 0) && (
            <label className="inline-flex items-center gap-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)]/60 px-2.5 py-1.5 text-[12px] text-[var(--text-secondary)]">
              <Database className="h-3.5 w-3.5" />
              <span>Include sample data</span>
              <Switch
                checked={includeDemo}
                onCheckedChange={setIncludeDemo}
                aria-label="Toggle sample demo data"
              />
            </label>
          )}
          <Link href="/assistant">
            <Button variant="ai" size="sm">
              <Sparkles className="h-3.5 w-3.5" />
              Research Assistant
            </Button>
          </Link>
        </div>
      </div>

      {/* KPI Strip */}
      {loading || !data ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-24 w-full rounded-md" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4">
            <div className="text-[12px] text-[var(--text-secondary)]">Total forms</div>
            <div className="mt-1.5 text-[26px] font-semibold tracking-tight leading-none">
              {data.metrics.totalForms}
            </div>
            <div className="mt-2 text-[11px] text-[var(--text-muted)]">
              {data.metrics.demoProjects > 0 && includeDemo
                ? `${data.metrics.demoProjects} sample project${data.metrics.demoProjects === 1 ? "" : "s"}`
                : "Stored workspace records"}
            </div>
          </div>

          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4">
            <div className="text-[12px] text-[var(--text-secondary)]">
              Active collection projects
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-[26px] font-semibold tracking-tight leading-none">
                {data.metrics.activeProjects}
              </span>
              <span className="inline-flex h-2 w-2 rounded-full bg-[#22C55E]" />
            </div>
            <div className="mt-2 text-[11px] text-[var(--text-muted)]">
              Published and accepting responses
            </div>
          </div>

          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4">
            <div className="text-[12px] text-[var(--text-secondary)]">Total responses</div>
            <div className="mt-1.5 text-[26px] font-semibold tracking-tight leading-none">
              {data.metrics.totalResponses}
            </div>
            <div className="mt-2 text-[11px] text-[var(--text-muted)]">
              {data.metrics.formResponses} form · {data.metrics.conversationalResponses}{" "}
              conversational
            </div>
          </div>

          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4">
            <div className="text-[12px] text-[var(--text-secondary)]">Completion rate</div>
            <div className="mt-1.5 text-[26px] font-semibold tracking-tight leading-none">
              {data.metrics.completionRate}%
            </div>
            <div className="mt-2 text-[11px] text-[var(--text-muted)]">
              {data.metrics.completedResponses} of {data.metrics.totalResponses} completed
            </div>
          </div>
        </div>
      )}

      {/* Quick Actions Bar */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => quickCreate("form_only")}
          disabled={quickCreating !== null}
          className="flex items-center gap-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3.5 py-3 text-left transition-colors hover:bg-[var(--bg-secondary)] cursor-pointer"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)]">
            <FileText className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[13px] font-medium">Create a form</div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Traditional structured builder
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => quickCreate("conversational_only")}
          disabled={quickCreating !== null}
          className="flex items-center gap-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3.5 py-3 text-left transition-colors hover:bg-[var(--bg-secondary)] cursor-pointer"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-[#14B8A6]/30 bg-[#14B8A6]/10 text-[#14B8A6]">
            <MessageSquare className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[13px] font-medium">Conversational survey</div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Adaptive AI interviewer
            </div>
          </div>
        </button>

        <Link
          href="/assistant"
          className="flex items-center gap-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3.5 py-3 text-left transition-colors hover:bg-[var(--bg-secondary)]"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-[#14B8A6]/30 bg-[#14B8A6]/10 text-[#14B8A6]">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[13px] font-medium">Ask Research Assistant</div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Generate or analyze studies
            </div>
          </div>
        </Link>

        <Link
          href="/templates"
          className="flex items-center gap-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3.5 py-3 text-left transition-colors hover:bg-[var(--bg-secondary)]"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)]">
            <LayoutTemplate className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[13px] font-medium">Explore templates</div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Ready-to-use research kits
            </div>
          </div>
        </Link>
      </div>

      {/* Main Grid: Trend + Activity */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="lg:col-span-8 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-[14px] font-semibold">Response activity</h2>
              <p className="text-[12px] text-[var(--text-secondary)]">
                Daily submissions across form and conversational collection modes
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#3B82F6]" /> Form
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#14B8A6]" /> Conversational
              </span>
            </div>
          </div>

          <div className="h-52 w-full">
            {data && data.trend.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.trend} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="day"
                    tick={{ fontSize: 11, fill: axisColor }}
                    tickFormatter={(v: string) => v.slice(5)}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: axisColor }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: tooltipBg,
                      borderColor: tooltipBorder,
                      borderRadius: "6px",
                      fontSize: "12px",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="form"
                    stackId="1"
                    stroke="#3B82F6"
                    fill="#3B82F6"
                    fillOpacity={0.14}
                    name="Form"
                  />
                  <Area
                    type="monotone"
                    dataKey="conversational"
                    stackId="1"
                    stroke="#14B8A6"
                    fill="#14B8A6"
                    fillOpacity={0.2}
                    name="Conversational"
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-[12px] text-[var(--text-muted)]">
                No submission data for the current filter yet.
              </div>
            )}
          </div>
        </section>

        <section className="lg:col-span-4 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[14px] font-semibold">Recent activity</h2>
            <Activity className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          </div>
          <div className="flex-1 space-y-2.5 overflow-y-auto max-h-52">
            {data?.recentActivity.length ? (
              data.recentActivity.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-start gap-2.5 border-b border-[var(--border-subtle)] pb-2 last:border-0 last:pb-0"
                >
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[12px] text-[var(--text-primary)] leading-snug">
                      {formatActivityLabel(ev)}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {ev.user_name} · {formatRelativeTime(ev.created_at)}
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <div className="text-[12px] text-[var(--text-muted)]">
                No workspace events recorded yet.
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Recent Projects Table */}
      <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
        <div className="flex items-center justify-between border-b border-[var(--border-primary)] px-4 py-3">
          <div>
            <h2 className="text-[14px] font-semibold">Recent projects</h2>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Click any project to manage its builder, responses, insights, or public share link.
            </p>
          </div>
          <Link
            href="/forms"
            className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            View all <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {!loading && data && data.recentProjects.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<FileText className="h-4 w-4" />}
              title="No matching projects"
              description={
                includeDemo
                  ? "Create your first research form or conversational interview study."
                  : "Sample data is hidden. Create a new project or toggle sample data back on."
              }
              action={
                <Button size="sm" onClick={() => quickCreate("form_only")}>
                  <Plus className="h-3.5 w-3.5" /> Create project
                </Button>
              }
            />
          </div>
        ) : (
          <>
            {/* Mobile Card Layout for Recent Projects */}
            <div className="divide-y divide-[var(--border-subtle)] md:hidden">
              {(data?.recentProjects ?? []).map((p) => (
                <div key={p.id} className="p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        href={`/projects/${p.id}`}
                        className="font-semibold text-[13px] text-[var(--text-primary)] hover:underline break-words"
                      >
                        {p.title}
                      </Link>
                      {p.folder_name && (
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {p.folder_name}
                        </div>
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
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={p.collection_mode === "form_only" ? "neutral" : "teal"}>
                        {MODE_LABELS[p.collection_mode] ?? p.collection_mode}
                      </Badge>
                      <span className="font-mono">{p.response_count} resp.</span>
                      <span>· {formatRelativeTime(p.updated_at)}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Link href={`/projects/${p.id}?tab=builder`}>
                        <Button variant="ghost" size="xs">Edit</Button>
                      </Link>
                      <Link href={`/projects/${p.id}?tab=insights`}>
                        <Button variant="ghost" size="xs">Insights</Button>
                      </Link>
                      {p.status === "published" && (
                        <Link
                          href={`/c/${p.slug}`}
                          target="_blank"
                          className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                          aria-label="Open public link"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]/50 text-[11px] font-medium uppercase tracking-wider text-[var(--text-secondary)]">
                  <th className="px-3 py-2.5">Form / Project</th>
                  <th className="px-3 py-2.5">Mode</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Resp.</th>
                  <th className="px-3 py-2.5">Updated</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] text-[13px]">
                {(data?.recentProjects ?? []).map((p) => (
                  <tr
                    key={p.id}
                    className="hover:bg-[var(--bg-secondary)]/50 transition-colors"
                  >
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link
                          href={`/projects/${p.id}`}
                          className="font-medium text-[var(--text-primary)] hover:underline"
                        >
                          {p.title}
                        </Link>
                        {p.is_demo && <Badge variant="amber">Sample</Badge>}
                      </div>
                      {p.folder_name && (
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {p.folder_name}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge variant={p.collection_mode === "form_only" ? "neutral" : "teal"}>
                        {MODE_LABELS[p.collection_mode] ?? p.collection_mode}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5">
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
                    <td className="px-3 py-2.5 text-right font-mono text-[12px]">
                      {p.response_count}
                    </td>
                    <td className="px-3 py-2.5 text-[12px] text-[var(--text-secondary)] whitespace-nowrap">
                      {formatRelativeTime(p.updated_at)}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <Link href={`/projects/${p.id}?tab=builder`}>
                          <Button variant="ghost" size="xs">
                            Edit
                          </Button>
                        </Link>
                        <Link href={`/projects/${p.id}?tab=insights`}>
                          <Button variant="ghost" size="xs">
                            Insights
                          </Button>
                        </Link>
                        {p.status === "published" && (
                          <Link
                            href={`/c/${p.slug}`}
                            target="_blank"
                            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                            title="Open public collection link"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>
    </div>
  );
}
