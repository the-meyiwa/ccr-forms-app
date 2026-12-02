"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  Sparkles,
  RefreshCw,
  CheckCircle2,
  Edit3,
  Merge,
  Split,
  EyeOff,
  Eye,
  Quote,
  BarChart3,
  AlertTriangle,
  Info,
  HelpCircle,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Input, Select, Label } from "@/components/ui/form-controls";
import { Badge, EmptyState, Skeleton } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { useTheme, useToast } from "@/components/providers";
import {
  normalizeInsightCategory,
  type AiInsight,
  type CanonicalInsightCategory,
  type Theme,
} from "@/types/domain";
import type {
  AnalyticalLimitation,
  CrossRespondentComparison,
  DescriptiveStatBlock,
  DimensionCoverageItem,
  SurfacedContradiction,
} from "@/lib/ai/services/analysis-and-reports";

interface InsightsPayload {
  aiConfigured: boolean;
  stats: {
    totalSubmissions: number;
    formSubmissions: number;
    conversationalSubmissions: number;
    avgDurationSeconds: number | null;
    questionStats: DescriptiveStatBlock[];
  };
  themes: Theme[];
  insights: AiInsight[];
  researchCoverage?: DimensionCoverageItem[];
  emergentThemes?: Array<{
    id: string;
    name: string;
    frequencyCount: number;
    respondentPercentage: number;
  }>;
  crossRespondent?: CrossRespondentComparison;
  contradictions?: SurfacedContradiction[];
  analyticalLimitations?: AnalyticalLimitation[];
  lastProcessedMeta?: {
    providers?: string[];
    themeModel?: string | null;
    insightModel?: string | null;
    fallbackUsed?: boolean;
    crossValidated?: boolean;
    processedAt?: string;
  } | null;
}

const EPISTEMIC_META: Record<
  CanonicalInsightCategory,
  {
    label: string;
    subtitle: string;
    badgeVariant: "green" | "teal" | "blue" | "amber" | "neutral";
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  explicit_statement: {
    label: "Explicit Respondent Statements",
    subtitle: "Information directly communicated verbatim by respondents",
    badgeVariant: "green",
    icon: CheckCircle2,
  },
  clarified_statement: {
    label: "Clarified Respondent Statements",
    subtitle: "Details clarified by respondents during adaptive follow-up turns",
    badgeVariant: "teal",
    icon: CheckCircle2,
  },
  observed_pattern: {
    label: "Observed Patterns",
    subtitle: "Recurring descriptive patterns identified across multiple responses",
    badgeVariant: "blue",
    icon: Info,
  },
  ai_interpretation: {
    label: "AI-Generated Interpretations",
    subtitle: "Tentative contextual explanations — distinct from reported facts",
    badgeVariant: "amber",
    icon: AlertTriangle,
  },
  unverified_hypothesis: {
    label: "Unverified Hypotheses",
    subtitle: "Exploratory ideas requiring additional research or validation",
    badgeVariant: "neutral",
    icon: HelpCircle,
  },
};

export function InsightsTab({ projectId }: { projectId: string }) {
  const { theme } = useTheme();
  const { toast } = useToast();

  const [data, setData] = useState<InsightsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);

  // Theme management dialogs
  const [renameTheme, setRenameTheme] = useState<Theme | null>(null);
  const [renameVal, setRenameVal] = useState("");
  const [renameDesc, setRenameDesc] = useState("");

  const [mergeSource, setMergeSource] = useState<Theme | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState("");

  const [splitTheme, setSplitTheme] = useState<Theme | null>(null);
  const [splitName, setSplitName] = useState("");
  const [splitEvidenceIds, setSplitEvidenceIds] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/insights`);
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    load();
  }, [load]);

  async function runProcessing() {
    setProcessing(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/insights`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Processing failed");
      toast({
        title: "Intelligence updated",
        description: `Identified ${json.themesCount} theme(s) and ${json.insightsCount} evidence-linked insight(s).`,
        variant: "success",
      });
      load();
    } catch (err) {
      toast({
        title: "Processing failed",
        description: err instanceof Error ? err.message : "Could not process responses.",
        variant: "error",
      });
    } finally {
      setProcessing(false);
    }
  }

  async function patchInsights(payload: Record<string, unknown>, successMsg: string) {
    const res = await fetch(`/api/projects/${projectId}/insights`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      toast({ title: successMsg, variant: "success" });
      load();
    } else {
      toast({ title: "Action failed", variant: "error" });
    }
  }

  if (loading || !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const activeThemes = data.themes.filter((t) => !t.is_excluded);
  const excludedThemes = data.themes.filter((t) => t.is_excluded);
  const gridStroke = theme === "dark" ? "#262626" : "#EAEAEA";
  const axisColor = theme === "dark" ? "#A1A1AA" : "#737373";
  const tooltipBg = theme === "dark" ? "#141414" : "#FFFFFF";
  const tooltipBorder = theme === "dark" ? "#292929" : "#E5E5E5";

  return (
    <div className="space-y-6">
      {/* Action Banner */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[15px] font-semibold whitespace-nowrap">Research Intelligence Engine</h2>
            {!data.aiConfigured && (
              <Badge variant="amber">
                Demo Synthesis Mode (Set GEMINI_API_KEY / OPENAI_API_KEY for live LLM)
              </Badge>
            )}
          </div>
          <p className="text-[12px] text-[var(--text-secondary)]">
            Analyzes {data.stats.totalSubmissions} stored response(s) without overwriting raw data. Strictly separates reported facts from AI interpretations.
            {data.lastProcessedMeta?.insightModel && (
              <span className="ml-1.5 font-mono text-[11px] text-[var(--text-muted)]">
                · Last model: {data.lastProcessedMeta.insightModel}
                {data.lastProcessedMeta.fallbackUsed ? " (fallback)" : ""}
              </span>
            )}
          </p>
        </div>
        <Button
          variant="ai"
          size="sm"
          onClick={runProcessing}
          loading={processing}
          disabled={data.stats.totalSubmissions === 0}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Process & Refresh Insights
        </Button>
      </div>

      {/* SECTION 1: Epistemic 4-Tier AI-Derived Insights */}
      <section className="space-y-4">
        <div>
          <h3 className="text-[16px] font-semibold">
            Structured Findings & Epistemic Separation
          </h3>
          <p className="text-[12px] text-[var(--text-secondary)]">
            Every finding is explicitly classified so AI interpretations and unverified hypotheses are never confused with respondent statements.
          </p>
        </div>

        {data.insights.length === 0 ? (
          <EmptyState
            icon={<Sparkles className="h-4 w-4" />}
            title="No processed insights yet"
            description="Collect responses and click Process & Refresh Insights to extract themes and categorized findings."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {(
              [
                "explicit_statement",
                "clarified_statement",
                "observed_pattern",
                "ai_interpretation",
                "unverified_hypothesis",
              ] as CanonicalInsightCategory[]
            ).map((cat) => {
              const meta = EPISTEMIC_META[cat];
              const Icon = meta.icon;
              const items = data.insights.filter(
                (i) => normalizeInsightCategory(i.category) === cat
              );
              return (
                <div
                  key={cat}
                  className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between border-b border-[var(--border-subtle)] pb-2.5">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <Icon className="h-4 w-4 text-[var(--text-primary)]" />
                        <h4 className="text-[14px] font-semibold">{meta.label}</h4>
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {meta.subtitle}
                      </p>
                    </div>
                    <Badge variant={meta.badgeVariant}>{items.length}</Badge>
                  </div>

                  {items.length === 0 ? (
                    <div className="py-4 text-[12px] text-[var(--text-muted)]">
                      None identified in this category.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {items.map((ins) => (
                        <div
                          key={ins.id}
                          className="rounded border border-[var(--border-primary)] bg-[var(--bg-primary)] p-3 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="text-[13px] font-medium leading-snug">
                              {ins.title}
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                patchInsights(
                                  {
                                    action: "verify_insight",
                                    insightId: ins.id,
                                    isVerified: !ins.is_verified,
                                  },
                                  ins.is_verified
                                    ? "Marked unverified"
                                    : "Verified by researcher"
                                )
                              }
                              className="shrink-0 cursor-pointer"
                              title="Toggle researcher verification"
                            >
                              <Badge variant={ins.is_verified ? "green" : "neutral"}>
                                {ins.is_verified ? "Verified ✓" : "Mark verified"}
                              </Badge>
                            </button>
                          </div>
                          <p className="text-[12px] text-[var(--text-secondary)]">
                            {ins.description}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                            <Badge variant="neutral">
                              Confidence: {ins.confidence_level}
                            </Badge>
                            <span>{ins.confidence_explanation}</span>
                          </div>
                          {ins.evidence_refs.length > 0 && (
                            <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                                Supporting Evidence ({ins.evidence_refs.length})
                              </div>
                              {ins.evidence_refs.map((ref, idx) => (
                                <div
                                  key={`${ins.id}-ref-${idx}`}
                                  className="flex items-start gap-1.5 border-l-2 border-[#14B8A6] pl-2 text-[11px] text-[var(--text-secondary)]"
                                >
                                  <span className="font-mono font-semibold text-[var(--text-primary)] shrink-0">
                                    {ref.respondent_code}:
                                  </span>
                                  <span className="italic">&ldquo;{ref.quote}&rdquo;</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* SECTION 2: Thematic Analysis (with Rename / Merge / Split / Exclude) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[16px] font-semibold">Thematic Analysis</h3>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Rename, merge, split, or exclude themes. Rare low-frequency themes remain preserved for discovery.
            </p>
          </div>
          <Badge variant="neutral">{activeThemes.length} active themes</Badge>
        </div>

        {activeThemes.length === 0 ? (
          <div className="rounded-md border border-[var(--border-primary)] p-6 text-center text-[13px] text-[var(--text-muted)]">
            No active themes available yet.
          </div>
        ) : (
          <div className="space-y-3">
            {activeThemes.map((t) => (
              <div
                key={t.id}
                className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-[14px] font-semibold">{t.name}</h4>
                      <Badge variant="teal">
                        {t.frequency_count} respondent{t.frequency_count === 1 ? "" : "s"} (
                        {t.respondent_percentage}%)
                      </Badge>
                      {t.frequency_count === 1 && (
                        <Badge variant="amber">Low-frequency signal</Badge>
                      )}
                      {t.dimension_name ? (
                        <Badge variant="neutral">{t.dimension_name}</Badge>
                      ) : (
                        <Badge variant="teal">Emergent pattern</Badge>
                      )}
                    </div>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      {t.description}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setRenameTheme(t);
                        setRenameVal(t.name);
                        setRenameDesc(t.description);
                      }}
                    >
                      <Edit3 className="h-3 w-3" /> Rename
                    </Button>
                    {activeThemes.length > 1 && (
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => {
                          setMergeSource(t);
                          setMergeTargetId(
                            activeThemes.find((x) => x.id !== t.id)?.id ?? ""
                          );
                        }}
                      >
                        <Merge className="h-3 w-3" /> Merge
                      </Button>
                    )}
                    {t.evidence.length > 1 && (
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => {
                          setSplitTheme(t);
                          setSplitName(`${t.name} — Sub-theme`);
                          setSplitEvidenceIds([t.evidence[t.evidence.length - 1].id]);
                        }}
                      >
                        <Split className="h-3 w-3" /> Split
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() =>
                        patchInsights(
                          {
                            action: "toggle_exclude_theme",
                            themeId: t.id,
                            isExcluded: true,
                          },
                          "Theme excluded"
                        )
                      }
                    >
                      <EyeOff className="h-3 w-3" /> Exclude
                    </Button>
                  </div>
                </div>

                {t.evidence.length > 0 && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {t.evidence.map((ev) => (
                      <div
                        key={ev.id}
                        className="flex items-start gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 p-2.5 text-[12px]"
                      >
                        <Quote className="mt-0.5 h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                        <div className="min-w-0">
                          <span className="font-mono text-[11px] font-semibold mr-1.5">
                            {ev.respondent_code}
                          </span>
                          <span className="text-[var(--text-secondary)]">
                            &ldquo;{ev.quote}&rdquo;
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {excludedThemes.length > 0 && (
          <div className="rounded-md border border-dashed border-[var(--border-primary)] p-3 space-y-2">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Excluded themes ({excludedThemes.length})
            </div>
            <div className="flex flex-wrap gap-2">
              {excludedThemes.map((t) => (
                <Button
                  key={t.id}
                  variant="outline"
                  size="xs"
                  onClick={() =>
                    patchInsights(
                      {
                        action: "toggle_exclude_theme",
                        themeId: t.id,
                        isExcluded: false,
                      },
                      "Theme restored"
                    )
                  }
                >
                  <Eye className="h-3 w-3" /> Restore &ldquo;{t.name}&rdquo;
                </Button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* SECTION 2.5: Research Coverage & Emerging Dimensions (Section 8.2 & 8.4) */}
      {((data.researchCoverage && data.researchCoverage.length > 0) ||
        (data.emergentThemes && data.emergentThemes.length > 0)) && (
        <section className="space-y-3">
          <div>
            <h3 className="text-[16px] font-semibold">Research Coverage & Emergent Discovery</h3>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Tracks how thoroughly collected evidence addresses each planned research dimension while surfacing unexpected emerging themes.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {(data.researchCoverage ?? []).map((dim) => {
              const statusMeta =
                dim.status === "strongly_covered"
                  ? { label: "Strongly covered", variant: "green" as const }
                  : dim.status === "partially_covered"
                  ? { label: "Partially covered", variant: "teal" as const }
                  : dim.status === "underexplored"
                  ? { label: "Underexplored", variant: "amber" as const }
                  : { label: "Insufficient evidence", variant: "neutral" as const };
              return (
                <div
                  key={dim.dimensionId}
                  className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold truncate">{dim.name}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {dim.priority} dimension · {dim.respondentCount} respondent(s) · {dim.linkedThemes} theme(s)
                      </div>
                    </div>
                    <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[var(--bg-secondary)] overflow-hidden">
                    <div
                      className="h-full bg-[#14B8A6] transition-[width] duration-[280ms]"
                      style={{ width: `${dim.coveragePct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          {data.emergentThemes && data.emergentThemes.length > 0 && (
            <div className="rounded-md border border-[#14B8A6]/30 bg-[#14B8A6]/5 p-3.5 space-y-1.5">
              <div className="text-[12px] font-semibold text-[var(--text-primary)]">
                Unexpected / Emergent Themes ({data.emergentThemes.length})
              </div>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Discovered outside your original predefined dimensions — review to decide whether to expand the study framework.
              </p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {data.emergentThemes.map((et) => (
                  <Badge key={et.id} variant="teal">
                    {et.name} ({et.frequencyCount} · {et.respondentPercentage}%)
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* SECTION 2.75: Cross-Respondent Comparison (Section 8.3) */}
      {data.crossRespondent && data.crossRespondent.themeModeComparison.length > 0 && (
        <section className="space-y-3">
          <div>
            <h3 className="text-[16px] font-semibold">Cross-Respondent Comparison</h3>
            <p className="text-[12px] text-[var(--text-secondary)]">
              {data.crossRespondent.methodologyNote}
            </p>
          </div>
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]/50 text-[11px] text-[var(--text-secondary)]">
                  <th className="px-4 py-2">Theme</th>
                  <th className="px-4 py-2">Origin</th>
                  <th className="px-4 py-2 text-right">Form Mode</th>
                  <th className="px-4 py-2 text-right">Conversational</th>
                  <th className="px-4 py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {data.crossRespondent.themeModeComparison.map((row) => (
                  <tr key={row.themeId}>
                    <td className="px-4 py-2 font-medium">{row.themeName}</td>
                    <td className="px-4 py-2">
                      <Badge variant={row.isEmergent ? "teal" : "neutral"}>
                        {row.isEmergent ? "Emergent" : "Planned"}
                      </Badge>
                    </td>
                    <td className="px-4 py-2 text-right font-mono">{row.formCount}</td>
                    <td className="px-4 py-2 text-right font-mono">{row.conversationalCount}</td>
                    <td className="px-4 py-2 text-right font-mono font-semibold">{row.totalCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* SECTION 2.8: Surfaced Contradictions & Analytical Limitations (Phase 5.C & 5.D) */}
      {((data.contradictions && data.contradictions.length > 0) ||
        (data.analyticalLimitations && data.analyticalLimitations.length > 0)) && (
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
              <div>
                <h3 className="text-[14px] font-semibold">Contradictions & Tensions</h3>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Conflicting statements surfaced explicitly rather than silently resolved.
                </p>
              </div>
              <Badge variant={data.contradictions && data.contradictions.length > 0 ? "amber" : "neutral"}>
                {data.contradictions?.length ?? 0}
              </Badge>
            </div>
            {!data.contradictions || data.contradictions.length === 0 ? (
              <p className="text-[12px] text-[var(--text-muted)]">
                No direct contradictions flagged across collected transcripts or responses.
              </p>
            ) : (
              <div className="space-y-2">
                {data.contradictions.map((c) => (
                  <div
                    key={c.id}
                    className="rounded border border-[#F59E0B]/30 bg-[#F59E0B]/5 p-2.5 text-[12px] space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold">{c.respondentCode}</span>
                      <Badge variant="amber">{c.source.replace(/_/g, " ")}</Badge>
                    </div>
                    <p className="text-[var(--text-primary)]">{c.description}</p>
                    {c.quote && (
                      <p className="border-l-2 border-[#F59E0B] pl-2 text-[11px] italic text-[var(--text-secondary)]">
                        &ldquo;{c.quote}&rdquo;
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
              <div>
                <h3 className="text-[14px] font-semibold">Analytical Limitations</h3>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Methodological safeguards automatically audited against this dataset.
                </p>
              </div>
              <Badge variant="neutral">{data.analyticalLimitations?.length ?? 0}</Badge>
            </div>
            <div className="space-y-2">
              {(data.analyticalLimitations ?? []).map((lim) => (
                <div
                  key={lim.code}
                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 p-2.5 text-[12px] space-y-0.5"
                >
                  <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                    <span
                      className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                        lim.severity === "warning" ? "bg-[#F59E0B]" : "bg-[#14B8A6]"
                      }`}
                    />
                    <span>{lim.title}</span>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] pl-3">
                    {lim.detail}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* SECTION 3: Descriptive Statistical Summaries */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[16px] font-semibold flex items-center gap-1.5">
              <BarChart3 className="h-4 w-4" /> Descriptive Statistical Summaries
            </h3>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Applied strictly to structured quantitative and categorical questions. Sample sizes and missing counts are always disclosed; no causal claims inferred.
            </p>
          </div>
          <Badge variant="neutral">n = {data.stats.formSubmissions} form responses</Badge>
        </div>

        {data.stats.questionStats.length === 0 ? (
          <div className="rounded-md border border-[var(--border-primary)] p-5 text-[12px] text-[var(--text-muted)]">
            No structured quantitative or choice answers recorded yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {data.stats.questionStats.map((qs) => (
              <div
                key={qs.questionId}
                className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <h4 className="text-[13px] font-semibold leading-snug">
                    {qs.questionTitle}
                  </h4>
                  <Badge variant="neutral">
                    n={qs.sampleSize}
                    {qs.missingCount > 0 ? ` · ${qs.missingCount} missing` : ""}
                  </Badge>
                </div>

                {qs.numericStats && (
                  <div className="grid grid-cols-4 gap-2 text-center">
                    {[
                      ["Mean", qs.numericStats.mean],
                      ["Median", qs.numericStats.median],
                      ["Min", qs.numericStats.min],
                      ["Max", qs.numericStats.max],
                    ].map(([lbl, v]) => (
                      <div
                        key={String(lbl)}
                        className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 py-2"
                      >
                        <div className="text-[10px] uppercase text-[var(--text-muted)]">
                          {lbl}
                        </div>
                        <div className="font-mono text-[14px] font-semibold">{v}</div>
                      </div>
                    ))}
                  </div>
                )}

                {qs.distribution && qs.distribution.length > 0 && (
                  <div className="h-40 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={qs.distribution}
                        layout="vertical"
                        margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke={gridStroke}
                          horizontal={false}
                        />
                        <XAxis
                          type="number"
                          allowDecimals={false}
                          tick={{ fontSize: 11, fill: axisColor }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          type="category"
                          dataKey="label"
                          width={120}
                          tick={{ fontSize: 11, fill: axisColor }}
                          tickFormatter={(v: string) =>
                            v.length > 18 ? `${v.slice(0, 17)}…` : v
                          }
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
                        <Bar dataKey="count" fill="#14B8A6" radius={[0, 3, 3, 0]} name="Responses" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Rename Theme Dialog */}
      <Dialog
        open={Boolean(renameTheme)}
        onClose={() => setRenameTheme(null)}
        title="Rename theme"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setRenameTheme(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={async () => {
                if (!renameTheme || !renameVal.trim()) return;
                await patchInsights(
                  {
                    action: "rename_theme",
                    themeId: renameTheme.id,
                    name: renameVal,
                    description: renameDesc,
                  },
                  "Theme renamed"
                );
                setRenameTheme(null);
              }}
            >
              Save
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <Label>Theme name</Label>
            <Input value={renameVal} onChange={(e) => setRenameVal(e.target.value)} />
          </div>
          <div>
            <Label>Description</Label>
            <Input value={renameDesc} onChange={(e) => setRenameDesc(e.target.value)} />
          </div>
        </div>
      </Dialog>

      {/* Merge Themes Dialog */}
      <Dialog
        open={Boolean(mergeSource)}
        onClose={() => setMergeSource(null)}
        title={`Merge "${mergeSource?.name ?? ""}" into another theme`}
        description="All supporting evidence quotes will move into the target theme and frequencies will recalculate."
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setMergeSource(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={async () => {
                if (!mergeSource || !mergeTargetId) return;
                await patchInsights(
                  {
                    action: "merge_themes",
                    sourceThemeId: mergeSource.id,
                    targetThemeId: mergeTargetId,
                  },
                  "Themes merged"
                );
                setMergeSource(null);
              }}
            >
              Merge Themes
            </Button>
          </>
        }
      >
        <div>
          <Label>Target theme</Label>
          <Select
            value={mergeTargetId}
            onChange={(e) => setMergeTargetId(e.target.value)}
          >
            {activeThemes
              .filter((x) => x.id !== mergeSource?.id)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} ({x.frequency_count} respondents)
                </option>
              ))}
          </Select>
        </div>
      </Dialog>

      {/* Split Theme Dialog */}
      <Dialog
        open={Boolean(splitTheme)}
        onClose={() => setSplitTheme(null)}
        title={`Split "${splitTheme?.name ?? ""}"`}
        description="Select one or more evidence items to move into a new distinct theme."
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setSplitTheme(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!splitName.trim() || splitEvidenceIds.length === 0}
              onClick={async () => {
                if (!splitTheme) return;
                await patchInsights(
                  {
                    action: "split_theme",
                    themeId: splitTheme.id,
                    newThemeName: splitName,
                    evidenceIds: splitEvidenceIds,
                  },
                  "Theme split cleanly"
                );
                setSplitTheme(null);
              }}
            >
              Create Split Theme
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <Label>New theme name</Label>
            <Input value={splitName} onChange={(e) => setSplitName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Evidence quotes to move</Label>
            {(splitTheme?.evidence ?? []).map((ev) => {
              const checked = splitEvidenceIds.includes(ev.id);
              return (
                <label
                  key={ev.id}
                  className="flex items-start gap-2 rounded border border-[var(--border-primary)] p-2 text-[12px] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setSplitEvidenceIds((prev) =>
                        e.target.checked
                          ? [...prev, ev.id]
                          : prev.filter((id) => id !== ev.id)
                      )
                    }
                    className="mt-0.5 accent-[#14B8A6]"
                  />
                  <span>
                    <strong className="font-mono">{ev.respondent_code}:</strong> {ev.quote}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      </Dialog>
    </div>
  );
}
