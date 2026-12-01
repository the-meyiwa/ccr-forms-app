"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import {
  Link2,
  ExternalLink,
  Sparkles,
  CheckCircle2,
  Clock,
  Users,
  MessageSquare,
  FileText,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/primitives";
import { useToast } from "@/components/providers";
import { formatDuration } from "@/lib/utils";
import type { FullProjectData } from "@/lib/db/projects";

export function ProjectOverviewTab({
  data,
  onNavigateTab,
  onRefresh,
}: {
  data: FullProjectData;
  onNavigateTab: (tab: string) => void;
  onRefresh: () => void;
}) {
  const { toast } = useToast();
  const [stats, setStats] = useState<{
    totalSubmissions: number;
    formSubmissions: number;
    conversationalSubmissions: number;
    avgDurationSeconds: number | null;
  } | null>(null);
  const [qrUrl, setQrUrl] = useState<string>("");
  const [publicUrl, setPublicUrl] = useState<string>("");
  const [toggling, setToggling] = useState(false);

  useEffect(() => {
    const url = `${window.location.origin}/c/${data.project.slug}`;
    setPublicUrl(url);
    QRCode.toDataURL(url, { width: 160, margin: 1 })
      .then(setQrUrl)
      .catch(() => {});

    fetch(`/api/projects/${data.project.id}/insights`)
      .then((r) => r.json())
      .then((json) => {
        if (json.stats) setStats(json.stats);
      })
      .catch(() => {});
  }, [data.project.id, data.project.slug]);

  async function togglePublish() {
    setToggling(true);
    try {
      const next = data.project.status === "published" ? "draft" : "published";
      const res = await fetch(`/api/projects/${data.project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      if (!res.ok) throw new Error();
      toast({
        title: next === "published" ? "Project published" : "Project unpublished",
        variant: "success",
      });
      onRefresh();
    } catch {
      toast({ title: "Status update failed", variant: "error" });
    } finally {
      setToggling(false);
    }
  }

  function copyLink() {
    navigator.clipboard.writeText(publicUrl);
    toast({ title: "Public link copied", description: publicUrl, variant: "success" });
  }

  return (
    <div className="space-y-5">
      {/* KPI Grid */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4">
          <div className="flex items-center justify-between text-[12px] text-[var(--text-secondary)]">
            <span>Total responses</span>
            <Users className="h-3.5 w-3.5" />
          </div>
          <div className="mt-1.5 text-[24px] font-semibold">
            {stats?.totalSubmissions ?? 0}
          </div>
        </div>
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4">
          <div className="flex items-center justify-between text-[12px] text-[var(--text-secondary)]">
            <span>Form submissions</span>
            <FileText className="h-3.5 w-3.5" />
          </div>
          <div className="mt-1.5 text-[24px] font-semibold">
            {stats?.formSubmissions ?? 0}
          </div>
        </div>
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4">
          <div className="flex items-center justify-between text-[12px] text-[var(--text-secondary)]">
            <span>Conversational sessions</span>
            <MessageSquare className="h-3.5 w-3.5 text-[#14B8A6]" />
          </div>
          <div className="mt-1.5 text-[24px] font-semibold">
            {stats?.conversationalSubmissions ?? 0}
          </div>
        </div>
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4">
          <div className="flex items-center justify-between text-[12px] text-[var(--text-secondary)]">
            <span>Avg. completion time</span>
            <Clock className="h-3.5 w-3.5" />
          </div>
          <div className="mt-1.5 text-[24px] font-semibold">
            {formatDuration(stats?.avgDurationSeconds)}
          </div>
        </div>
      </div>

      {/* Share & Distribution + Research Framework Summary */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="lg:col-span-7 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[15px] font-semibold">Public Collection & Distribution</h2>
              <p className="text-[12px] text-[var(--text-secondary)]">
                Share this link with respondents. No login required unless restricted in Settings.
              </p>
            </div>
            <Button
              size="sm"
              variant={data.project.status === "published" ? "secondary" : "primary"}
              onClick={togglePublish}
              loading={toggling}
            >
              {data.project.status === "published" ? "Unpublish" : "Publish Now"}
            </Button>
          </div>

          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="flex-1 space-y-2.5">
              <div className="flex items-center gap-2 rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2 font-mono text-[12px]">
                <span className="truncate flex-1">{publicUrl || `/c/${data.project.slug}`}</span>
                <button
                  type="button"
                  onClick={copyLink}
                  className="shrink-0 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  title="Copy URL"
                >
                  <Link2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="xs" onClick={copyLink}>
                  <Link2 className="h-3 w-3" /> Copy link
                </Button>
                {data.project.status === "published" && (
                  <Link href={`/c/${data.project.slug}`} target="_blank">
                    <Button variant="outline" size="xs">
                      <ExternalLink className="h-3 w-3" /> Open public page
                    </Button>
                  </Link>
                )}
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => onNavigateTab("settings")}
                >
                  Embed & access settings →
                </Button>
              </div>
            </div>
            {qrUrl && (
              <div className="shrink-0 rounded border border-[var(--border-primary)] bg-white p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qrUrl} alt="Collection QR code" className="h-24 w-24" />
              </div>
            )}
          </div>
        </section>

        <section className="lg:col-span-5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold">Research Framework</h2>
            <Badge variant="teal">
              {data.dimensions.length} dimensions
            </Badge>
          </div>

          {data.objectives.length > 0 ? (
            <ul className="space-y-1.5 text-[12px] text-[var(--text-secondary)]">
              {data.objectives.map((o) => (
                <li key={o.id} className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#14B8A6]" />
                  <span>{o.title}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[12px] text-[var(--text-muted)]">
              No research objectives configured yet. Add them in Builder → Research & AI Config.
            </p>
          )}

          <div className="flex flex-wrap gap-1.5 pt-1">
            {data.dimensions.map((d) => (
              <Badge key={d.id} variant={d.priority === "required" ? "neutral" : "blue"}>
                {d.name}
              </Badge>
            ))}
          </div>

          <div className="pt-2 flex flex-wrap gap-2 border-t border-[var(--border-subtle)]">
            <Button
              variant="outline"
              size="xs"
              onClick={() => onNavigateTab("insights")}
            >
              View Insights
            </Button>
            <Link href={`/assistant?projectId=${data.project.id}`}>
              <Button variant="ai" size="xs">
                <Sparkles className="h-3 w-3" /> Ask Research Assistant
              </Button>
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
