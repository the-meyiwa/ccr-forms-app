"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useParams, useSearchParams, useRouter } from "next/navigation";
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
import { FormBuilder } from "@/components/project/form-builder";
import { ResponsesTab } from "@/components/project/responses-tab";
import { ConversationsTab } from "@/components/project/conversations-tab";
import { InsightsTab } from "@/components/project/insights-tab";
import { ReportsTab } from "@/components/project/reports-tab";
import { SettingsTab } from "@/components/project/settings-tab";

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

  const initialTab = (searchParams.get("tab") as TabId | null) ?? "overview";
  const [activeTab, setActiveTab] = useState<TabId>(
    TABS.some((t) => t.id === initialTab) ? initialTab : "overview"
  );
  const [data, setData] = useState<FullProjectData | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const loadProject = useCallback(async () => {
    try {
      const res = await fetch(`/api/projects/${params.id}`);
      if (res.status === 404) {
        setNotFound(true);
        return;
      }
      if (res.ok) {
        setData(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    loadProject();
  }, [loadProject]);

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
