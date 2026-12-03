"use client";

import React, { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Cpu, Database, CheckCircle2, AlertTriangle, RefreshCw, Gauge } from "lucide-react";
import { Badge, Skeleton } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/utils";
import { getClientPerfSnapshot, type ClientPerfSnapshot } from "@/lib/perf";

interface IntegrationsData {
  ai: {
    configured: boolean;
    mode?: "dual_live" | "single_live" | "demo_fallback";
    baseUrl: string;
    model: string;
    timeoutMs: number;
    maxRetries?: number;
    fallbackEnabled?: boolean;
    escalationEnabled?: boolean;
    crossValidationEnabled?: boolean;
    providers?: {
      gemini: { configured: boolean; model: string; advancedModel?: string; baseUrl: string };
      openai: { configured: boolean; model: string; advancedModel?: string; baseUrl: string };
    };
    routing?: Record<
      string,
      {
        primary: string;
        fallback: string;
        tier?: string;
        defaultReasoning?: string;
        primaryModel?: string;
        fallbackModel?: string;
      }
    >;
    errors?: string[];
    warnings?: string[];
  };
  aiUsageSummary?: {
    totalCalls: number;
    liveCalls: number;
    fallbackCalls: number;
    escalatedCalls?: number;
    simulatedCalls: number;
    errorCalls: number;
    totalTokens: number;
    totalCachedTokens?: number;
    totalEstimatedCostUsd?: number;
  };
  supabase: {
    configured: boolean;
    localFallback: string;
  };
  cloudflare?: {
    d1Active: boolean;
    r2Active: boolean;
  };
  recentUsage: Array<{
    requestId?: string;
    service: string;
    task?: string;
    provider?: string;
    model: string;
    tier?: string;
    reasoningEffort?: string;
    promptTokens: number;
    completionTokens: number;
    cachedTokens?: number;
    totalTokens?: number;
    estimatedCostUsd?: number;
    latencyMs: number;
    simulated: boolean;
    fallbackUsed?: boolean;
    escalated?: boolean;
    escalationReason?: string;
    status?: string;
    timestamp: string;
  }>;
  serverPerf?: {
    sampleCount: number;
    avgTotalMs: number;
    p95TotalMs: number;
    avgDbMs: number;
    errorCount: number;
    cacheHitRate: number;
    byRoute: Record<
      string,
      { count: number; avgMs: number; maxMs: number; avgQueries: number }
    >;
  };
}

interface ConnectivityResult {
  provider: string;
  configured: boolean;
  ok: boolean;
  model: string;
  advancedModel?: string;
  latencyMs: number;
  tokens: number;
  error?: string;
}

export default function IntegrationsPage() {
  const [testing, setTesting] = useState(false);
  const [testResults, setTestResults] = useState<ConnectivityResult[] | null>(null);
  const [clientPerf, setClientPerf] = useState<ClientPerfSnapshot | null>(null);

  const { data, refetch } = useQuery<IntegrationsData>({
    queryKey: ["workspace", "integrations"],
    queryFn: async () => {
      const r = await fetch("/api/workspace?view=integrations");
      if (!r.ok) throw new Error("Failed to load integrations");
      return (await r.json()) as IntegrationsData;
    },
    staleTime: 10_000,
  });

  useEffect(() => {
    setClientPerf(getClientPerfSnapshot());
    const id = setInterval(() => {
      setClientPerf(getClientPerfSnapshot());
    }, 2000);
    return () => clearInterval(id);
  }, []);

  async function runConnectivityCheck() {
    setTesting(true);
    try {
      const res = await fetch("/api/ai/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "both" }),
      });
      if (res.ok) {
        const json = await res.json();
        setTestResults(json.results ?? []);
        await refetch();
      }
    } finally {
      setTesting(false);
    }
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const gemini = data.ai.providers?.gemini;
  const openai = data.ai.providers?.openai;
  const summary = data.aiUsageSummary;

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-[var(--border-primary)] pb-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight">Integrations</h1>
          <p className="text-[13px] text-[var(--text-secondary)]">
            Centralized dual-provider AI orchestration (Gemini & OpenAI), model escalation policy, database status, and request telemetry.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={runConnectivityCheck} loading={testing}>
          <RefreshCw className="h-3.5 w-3.5" /> Test AI Connectivity
        </Button>
      </div>

      {data.ai.errors && data.ai.errors.length > 0 && (
        <div className="rounded-md border border-[#EF4444]/40 bg-[#EF4444]/5 p-3 text-[12px] text-[#EF4444] space-y-1">
          {data.ai.errors.map((err, i) => (
            <div key={i}>{err}</div>
          ))}
        </div>
      )}

      {data.ai.warnings && data.ai.warnings.length > 0 && (
        <div className="rounded-md border border-[#F59E0B]/40 bg-[#F59E0B]/5 p-3 text-[12px] text-[var(--text-secondary)] space-y-1">
          {data.ai.warnings.map((w, i) => (
            <div key={i}>{w}</div>
          ))}
        </div>
      )}

      {testResults && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {testResults.map((r) => (
            <div
              key={r.provider}
              className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-3 text-[12px] flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="font-semibold uppercase">{r.provider}</div>
                <div className="font-mono text-[11px] text-[var(--text-secondary)] truncate">
                  {r.model} {r.ok ? `· ${r.latencyMs}ms · ${r.tokens} tok` : `· ${r.error ?? "Failed"}`}
                </div>
              </div>
              <Badge variant={r.ok ? "green" : r.configured ? "red" : "amber"}>
                {r.ok ? "Connected" : r.configured ? "Error" : "Not Set"}
              </Badge>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[14px] font-semibold">
              <Cpu className="h-4 w-4 text-[#14B8A6]" /> Dual-Provider Model Catalogue
            </div>
            <Badge
              variant={
                data.ai.mode === "dual_live"
                  ? "green"
                  : data.ai.mode === "single_live"
                  ? "teal"
                  : "amber"
              }
            >
              {data.ai.mode === "dual_live" ? (
                <>
                  <CheckCircle2 className="h-3 w-3" /> Gemini + OpenAI Live
                </>
              ) : data.ai.mode === "single_live" ? (
                <>
                  <CheckCircle2 className="h-3 w-3" /> Single Provider Live
                </>
              ) : (
                <>
                  <AlertTriangle className="h-3 w-3" /> Demo Fallback Active
                </>
              )}
            </Badge>
          </div>
          <p className="text-[12px] text-[var(--text-secondary)]">
            Configured server-side via <code className="font-mono">GEMINI_API_KEY</code> and{" "}
            <code className="font-mono">OPENAI_API_KEY</code>. Conversational interviewing routes to Gemini; structured extraction, synthesis, and assistant tasks route to OpenAI with controlled advanced-model escalation.
          </p>
          <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 p-3 font-mono text-[11px] space-y-1.5 text-[var(--text-secondary)]">
            <div>
              Gemini ({gemini?.configured ? "Configured" : "Not set"}):{" "}
              <span className="text-[var(--text-primary)]">{gemini?.model}</span> · adv:{" "}
              <span className="text-[var(--text-primary)]">{gemini?.advancedModel}</span>
            </div>
            <div>
              OpenAI ({openai?.configured ? "Configured" : "Not set"}):{" "}
              <span className="text-[var(--text-primary)]">{openai?.model}</span> · adv:{" "}
              <span className="text-[var(--text-primary)]">{openai?.advancedModel}</span>
            </div>
            <div>
              Fallback: {data.ai.fallbackEnabled ? "Enabled" : "Disabled"} · Escalation:{" "}
              {data.ai.escalationEnabled !== false ? "Controlled" : "Disabled"} · Timeout:{" "}
              {data.ai.timeoutMs}ms
            </div>
          </div>
          {summary && summary.totalCalls > 0 && (
            <div className="grid grid-cols-3 gap-2 pt-1 text-center">
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 py-2">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Tokens</div>
                <div className="font-mono text-[13px] font-semibold">
                  {summary.totalTokens.toLocaleString()}
                </div>
              </div>
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 py-2">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Escalations</div>
                <div className="font-mono text-[13px] font-semibold">
                  {summary.escalatedCalls ?? 0}
                </div>
              </div>
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 py-2">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Est. Cost</div>
                <div className="font-mono text-[13px] font-semibold">
                  ${(summary.totalEstimatedCostUsd ?? 0).toFixed(4)}
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[14px] font-semibold">
              <Database className="h-4 w-4" /> Task Routing & Storage
            </div>
            <Badge variant={data.cloudflare?.d1Active ? "green" : data.supabase.configured ? "green" : "blue"}>
              {data.cloudflare?.d1Active
                ? "Cloudflare D1 Active"
                : data.supabase.configured
                ? "Supabase Configured"
                : "Local SQLite Active"}
            </Badge>
          </div>
          <p className="text-[12px] text-[var(--text-secondary)]">
            Active database: <code className="font-mono">{data.supabase.localFallback}</code>
            {data.cloudflare?.r2Active ? " · Storage: Cloudflare R2" : " · Storage: local data/uploads/"}.
          </p>
          {data.ai.routing && (
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 p-3 font-mono text-[11px] space-y-1 max-h-44 overflow-y-auto text-[var(--text-secondary)]">
              {Object.entries(data.ai.routing).map(([task, r]) => (
                <div key={task} className="flex items-center justify-between gap-2">
                  <span className="truncate">{task}</span>
                  <span className="shrink-0 text-[var(--text-primary)]">
                    {r.primaryModel ?? r.primary} → {r.fallbackModel ?? r.fallback}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Runtime Performance Telemetry */}
      <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[14px] font-semibold">
            <Gauge className="h-4 w-4 text-[#14B8A6]" /> Runtime Performance Telemetry
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="neutral">Passive Web Vitals + Server-Timing</Badge>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                setClientPerf(getClientPerfSnapshot());
                refetch();
              }}
            >
              <RefreshCw className="h-3 w-3" /> Refresh
            </Button>
          </div>
        </div>

        {/* Client Web Vitals Strip */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-3 py-2.5">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">FCP</div>
            <div className="mt-0.5 font-mono text-[15px] font-semibold">
              {clientPerf?.fcpMs !== null && clientPerf?.fcpMs !== undefined
                ? `${clientPerf.fcpMs}ms`
                : "—"}
            </div>
          </div>
          <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-3 py-2.5">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">LCP</div>
            <div className="mt-0.5 font-mono text-[15px] font-semibold">
              {clientPerf?.lcpMs !== null && clientPerf?.lcpMs !== undefined
                ? `${clientPerf.lcpMs}ms`
                : "—"}
            </div>
          </div>
          <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-3 py-2.5">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">INP</div>
            <div className="mt-0.5 font-mono text-[15px] font-semibold">
              {clientPerf?.inpMs !== null && clientPerf?.inpMs !== undefined
                ? `${clientPerf.inpMs}ms`
                : "—"}
            </div>
          </div>
          <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-3 py-2.5">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">CLS</div>
            <div className="mt-0.5 font-mono text-[15px] font-semibold">
              {clientPerf ? clientPerf.cls.toFixed(3) : "0.000"}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* UI Interaction & Route Paint Latencies */}
          <div className="space-y-2">
            <div className="text-[12px] font-medium text-[var(--text-secondary)]">
              UI Interaction & Route Paint Timings (Client)
            </div>
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 p-3 font-mono text-[11px] space-y-1.5 max-h-40 overflow-y-auto">
              {clientPerf &&
              (clientPerf.interactions.length > 0 || clientPerf.routeTransitions.length > 0) ? (
                <>
                  {clientPerf.interactions.slice(0, 8).map((item, idx) => (
                    <div key={`int-${idx}`} className="flex items-center justify-between gap-2">
                      <span className="truncate text-[var(--text-secondary)]">{item.name}</span>
                      <span className="shrink-0 text-[var(--text-primary)]">{item.durationMs}ms</span>
                    </div>
                  ))}
                  {clientPerf.routeTransitions.slice(0, 6).map((rt, idx) => (
                    <div key={`rt-${idx}`} className="flex items-center justify-between gap-2">
                      <span className="truncate text-[var(--text-secondary)]">{rt.name}</span>
                      <span className="shrink-0 text-[#0F766E] dark:text-[#2DD4BF]">
                        {rt.durationMs}ms
                      </span>
                    </div>
                  ))}
                </>
              ) : (
                <div className="text-[var(--text-muted)]">
                  Open menus, toggle theme, or navigate routes to capture live paint timings.
                </div>
              )}
            </div>
          </div>

          {/* Server API & DB Latency Breakdown */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[12px] font-medium text-[var(--text-secondary)]">
              <span>Server API & Database Latency</span>
              {data.serverPerf && data.serverPerf.sampleCount > 0 && (
                <span className="font-mono text-[11px]">
                  avg {data.serverPerf.avgTotalMs}ms · p95 {data.serverPerf.p95TotalMs}ms · db{" "}
                  {data.serverPerf.avgDbMs}ms
                </span>
              )}
            </div>
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 p-3 font-mono text-[11px] space-y-1.5 max-h-40 overflow-y-auto">
              {data.serverPerf && Object.keys(data.serverPerf.byRoute).length > 0 ? (
                Object.entries(data.serverPerf.byRoute).map(([route, stats]) => (
                  <div key={route} className="flex items-center justify-between gap-2">
                    <span className="truncate text-[var(--text-secondary)]">{route}</span>
                    <span className="shrink-0 text-[var(--text-primary)]">
                      {stats.avgMs}ms avg ({stats.maxMs}ms max · {stats.avgQueries}q)
                    </span>
                  </div>
                ))
              ) : (
                <div className="text-[var(--text-muted)]">
                  No API requests recorded in this server instance yet.
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
        <div className="border-b border-[var(--border-primary)] px-4 py-3 text-[14px] font-semibold">
          Model Transparency & Recent Invocations (No PII or Secrets Logged)
        </div>
        {data.recentUsage.length === 0 ? (
          <div className="p-5 text-[12px] text-[var(--text-muted)]">
            No AI service calls recorded in this server process yet. Trigger an interview turn, Research Assistant request, or Insights processing run to inspect live provider, model, escalation, cost, and latency telemetry.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]/50 text-[11px] text-[var(--text-secondary)]">
                  <th className="px-4 py-2">Service</th>
                  <th className="px-4 py-2">Model</th>
                  <th className="px-4 py-2">Status</th>
                  <th className="px-4 py-2 text-right">Tokens</th>
                  <th className="px-4 py-2 text-right">Est. Cost</th>
                  <th className="px-4 py-2 text-right">Latency</th>
                  <th className="px-4 py-2">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {data.recentUsage.map((u, i) => (
                  <tr key={`${u.requestId ?? u.timestamp}-${i}`}>
                    <td className="px-4 py-2">
                      <div className="font-medium">{u.service}</div>
                      {u.task && (
                        <div className="font-mono text-[10px] text-[var(--text-muted)]">
                          {u.task}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2 font-mono text-[11px]">
                      <div>{u.model}</div>
                      {u.reasoningEffort && (
                        <div className="text-[10px] text-[var(--text-muted)]">
                          reasoning: {u.reasoningEffort}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex flex-wrap gap-1">
                        <Badge
                          variant={
                            u.status === "error"
                              ? "red"
                              : u.simulated
                              ? "amber"
                              : u.fallbackUsed
                              ? "blue"
                              : "green"
                          }
                        >
                          {u.status === "error"
                            ? "Error"
                            : u.simulated
                            ? "Simulated"
                            : u.fallbackUsed
                            ? "Fallback"
                            : "Live"}
                        </Badge>
                        {u.escalated && (
                          <span title={u.escalationReason}>
                            <Badge variant="teal">Escalated</Badge>
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2 text-right font-mono">
                      {u.totalTokens ?? u.promptTokens + u.completionTokens}
                    </td>
                    <td className="px-4 py-2 text-right font-mono">
                      ${(u.estimatedCostUsd ?? 0).toFixed(5)}
                    </td>
                    <td className="px-4 py-2 text-right font-mono">{u.latencyMs}ms</td>
                    <td className="px-4 py-2 text-[var(--text-muted)] whitespace-nowrap">
                      {formatDateTime(u.timestamp)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
