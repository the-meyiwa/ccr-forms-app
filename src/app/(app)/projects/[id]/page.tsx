"use client";

import React, { useState, useCallback } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ExternalLink,
  Sparkles,
  LayoutDashboard,
  Wrench,
  Inbox,
  MessageSquare,
  Lightbulb,
  FileBarChart2,
  Settings,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Skeleton } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import type { FullProjectData } from "@/lib/db/projects";
import { ProjectOverviewTab } from "@/components/project/project-overview-tab";

function TabLoadingFallback() {
  return (
    <div className="space-y-3 py-2">
      <Skeleton className="h-10 w-1/3" />
      <Skeleton className="h-64 w-full rounded-md" />
    </div>
  );
}

// Code-split heavy project tabs (FormBuilder, Recharts Insights, Reports/OOXML) so initial route JS stays fast
const FormBuilder = dynamic(
  () => import("@/components/project/form-builder").then((m) => m.FormBuilder),
  { loading: () => <TabLoadingFallback /> }
);
const ResponsesTab = dynamic(
  () => import("@/components/project/responses-tab").then((m) => m.ResponsesTab),
  { loading: () => <TabLoadingFallback /> }
);
const ConversationsTab = dynamic(
  () => import("@/components/project/conversations-tab").then((m) => m.ConversationsTab),
  { loading: () => <TabLoadingFallback /> }
);
const InsightsTab = dynamic(
  () => import("@/components/project/insights-tab").then((m) => m.InsightsTab),
  { loading: () => <TabLoadingFallback /> }
);
const ReportsTab = dynamic(
  () => import("@/components/project/reports-tab").then((m) => m.ReportsTab),
  { loading: () => <TabLoadingFallback /> }
);
const SettingsTab = dynamic(
  () => import("@/components/project/settings-tab").then((m) => m.SettingsTab),
  { loading: () => <TabLoadingFallback /> }
);

const TABS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "builder", label: "Builder", icon: Wrench },
  { id: "responses", label: "Responses", icon: Inbox },
  { id: "conversations", label: "Conversations", icon: MessageSquare },
  { id: "insights", label: "Insights", icon: Lightbulb },
  { id: "reports", label: "Reports", icon: FileBarChart2 },
  { id: "settings", label: "Settings", icon: Settings },
] as const;

type TabId = (typeof TABS)[number]["id"];

export default function ProjectDetailPage() {
  return (
    <React.Suspense
      fallback={
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-4">
          <Skeleton className="h-12 w-1/2" />
          <Skeleton className="h-72 w-full" />
        </div>
      }
    >
      <ProjectDetailInner />
    </React.Suspense>
  );
}

function ProjectDetailInner() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();

  const initialTab = (searchParams.get("tab") as TabId | null) ?? "overview";
  const [activeTab, setActiveTab] = useState<TabId>(
    TABS.some((t) => t.id === initialTab) ? initialTab : "overview"
  );

  const { data, isLoading, error } = useQuery<FullProjectData | null>({
    queryKey: ["project", params.id],
    queryFn: async () => {
      const res = await fetch(`/api/projects/${params.id}`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("Failed to load project");
      return (await res.json()) as FullProjectData;
    },
    staleTime: 20_000,
  });

  const loading = isLoading && data === undefined;
  const notFound = !loading && (data === null || Boolean(error));

  const loadProject = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["project", params.id] });
    queryClient.invalidateQueries({ queryKey: ["projects"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  }, [queryClient, params.id]);

  function switchTab(tab: string) {
    const valid = TABS.find((t) => t.id === tab)?.id ?? "overview";
    setActiveTab(valid);
    router.replace(`/projects/${params.id}?tab=${valid}`, { scroll: false });
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-4">
        <Skeleton className="h-12 w-1/2" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  if (notFound || !data) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center space-y-3">
        <h1 className="text-[20px] font-semibold">Project not found</h1>
        <p className="text-[13px] text-[var(--text-secondary)]">
          This research project does not exist or belongs to another workspace.
        </p>
        <Link href="/forms">
          <Button size="sm">Back to All Forms</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6 space-y-5">
      {/* Project Header */}
      <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)] mb-1">
            <Link href="/forms" className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]">
              <ArrowLeft className="h-3.5 w-3.5" /> All Forms
            </Link>
            {data.project.folder_name && (
              <>
                <span>/</span>
                <span>{data.project.folder_name}</span>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[20px] sm:text-[22px] font-semibold tracking-tight leading-snug break-words">
              {data.project.title}
            </h1>
            <Badge
              variant={
                data.project.status === "published"
                  ? "green"
                  : data.project.status === "closed"
                  ? "red"
                  : "neutral"
              }
            >
              {data.project.status}
            </Badge>
            <Badge variant={data.project.collection_mode === "form_only" ? "neutral" : "teal"}>
              {data.project.collection_mode.replace(/_/g, " ")}
            </Badge>
            {data.project.is_demo && <Badge variant="amber">Sample Dataset</Badge>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link href={`/assistant?projectId=${data.project.id}`}>
            <Button variant="outline" size="sm">
              <Sparkles className="h-3.5 w-3.5 text-[#14B8A6]" /> Project Assistant
            </Button>
          </Link>
          {data.project.status === "published" && (
            <Link href={`/c/${data.project.slug}`} target="_blank">
              <Button size="sm">
                <ExternalLink className="h-3.5 w-3.5" /> Public Link
              </Button>
            </Link>
          )}
        </div>
      </div>

      {/* Horizontal Tab Bar — single scrollable row on mobile, clean wrap on desktop */}
      <div className="no-print -mx-4 px-4 sm:mx-0 sm:px-0 flex flex-nowrap sm:flex-wrap items-center gap-0.5 overflow-x-auto border-b border-[var(--border-primary)]">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => switchTab(tab.id)}
              className={cn(
                "inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-2 text-[13px] font-medium transition-colors cursor-pointer",
                active
                  ? "border-[var(--text-primary)] text-[var(--text-primary)]"
                  : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              <Icon
                className={cn(
                  "h-3.5 w-3.5",
                  tab.id === "insights" || tab.id === "conversations"
                    ? active
                      ? "text-[#14B8A6]"
                      : ""
                    : ""
                )}
              />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      <div>
        {activeTab === "overview" && (
          <ProjectOverviewTab
            data={data}
            onNavigateTab={switchTab}
            onRefresh={loadProject}
          />
        )}
        {activeTab === "builder" && (
          <FormBuilder data={data} onRefresh={loadProject} />
        )}
        {activeTab === "responses" && <ResponsesTab projectId={data.project.id} />}
        {activeTab === "conversations" && (
          <ConversationsTab projectId={data.project.id} />
        )}
        {activeTab === "insights" && <InsightsTab projectId={data.project.id} />}
        {activeTab === "reports" && (
          <ReportsTab projectId={data.project.id} projectSlug={data.project.slug} />
        )}
        {activeTab === "settings" && (
          <SettingsTab data={data} onRefresh={loadProject} />
        )}
      </div>
    </div>
  );
}
