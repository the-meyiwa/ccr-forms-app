"use client";

import React, { useEffect, useState } from "react";
import { Cpu, Database, CheckCircle2, AlertTriangle, RefreshCw } from "lucide-react";
import { Badge, Skeleton } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/utils";

interface IntegrationsData {
  ai: {
    configured: boolean;
    mode?: "dual_live" | "single_live" | "demo_fallback";
    baseUrl: string;
    model: string;
    timeoutMs: number;
    maxRetries?: number;
    fallbackEnabled?: boolean;
    crossValidationEnabled?: boolean;
    providers?: {
      gemini: { configured: boolean; model: string; baseUrl: string };
      openai: { configured: boolean; model: string; baseUrl: string };
    };
    routing?: Record<string, { primary: string; fallback: string }>;
    errors?: string[];
    warnings?: string[];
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
    service: string;
    task?: string;
    provider?: string;
    model: string;
    promptTokens: number;
    completionTokens: number;
    totalTokens?: number;
    latencyMs: number;
    simulated: boolean;
    fallbackUsed?: boolean;
    status?: string;
    timestamp: string;
  }>;
}

interface ConnectivityResult {
  provider: string;
  configured: boolean;
  ok: boolean;
  model: string;
  latencyMs: number;
  tokens: number;
  error?: string;
}

export default function IntegrationsPage() {
  const [data, setData] = useState<IntegrationsData | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResults, setTestResults] = useState<ConnectivityResult[] | null>(null);

  async function load() {
    const r = await fetch("/api/workspace?view=integrations");
    if (r.ok) setData(await r.json());
  }

  useEffect(() => {
    load();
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
        await load();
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

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-[var(--border-primary)] pb-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight">Integrations</h1>
          <p className="text-[13px] text-[var(--text-secondary)]">
            Server-side dual-provider AI orchestration (Gemini & OpenAI), relational database status, and runtime telemetry. API credentials never touch client code.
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
              <div>
                <div className="font-semibold uppercase">{r.provider}</div>
                <div className="font-mono text-[11px] text-[var(--text-secondary)]">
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
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[14px] font-semibold">
              <Cpu className="h-4 w-4 text-[#14B8A6]" /> Dual-Provider AI Layer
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
            Configure server-side <code className="font-mono">GEMINI_API_KEY</code> and{" "}
            <code className="font-mono">OPENAI_API_KEY</code> via <code className="font-mono">.env.local</code> or Cloudflare Worker Secrets. Task routing defaults to Gemini for conversational interviewing and OpenAI for structured analysis & reporting.
          </p>
          <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 p-3 font-mono text-[11px] space-y-1 text-[var(--text-secondary)]">
            <div>
              Gemini: {gemini?.configured ? "Configured" : "Not configured"} · {gemini?.model ?? "gemini-3.5-flash-lite"}
            </div>
            <div>
              OpenAI: {openai?.configured ? "Configured" : "Not configured"} · {openai?.model ?? "gpt-4o-mini"}
            </div>
            <div>
              Fallback: {data.ai.fallbackEnabled ? "Enabled" : "Disabled"} · Timeout: {data.ai.timeoutMs}ms · Retries: {data.ai.maxRetries ?? 2}
            </div>
          </div>
        </section>

        <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[14px] font-semibold">
              <Database className="h-4 w-4" /> Relational Database & Storage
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
            {data.cloudflare?.r2Active ? " · File storage: Cloudflare R2 (ccr-forms-uploads)" : " · File storage: local data/uploads/"}.
            D1 migrations live in <code className="font-mono">migrations/0001_initial_schema.sql</code> and Supabase PostgreSQL RLS migrations in <code className="font-mono">supabase/migrations/001_initial_schema.sql</code>.
          </p>
          {data.ai.routing && (
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 p-3 font-mono text-[11px] grid grid-cols-2 gap-1 text-[var(--text-secondary)]">
              {Object.entries(data.ai.routing).map(([task, r]) => (
                <div key={task} className="truncate">
                  {task}: <span className="text-[var(--text-primary)]">{r.primary}</span> → {r.fallback}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
        <div className="border-b border-[var(--border-primary)] px-4 py-3 text-[14px] font-semibold">
          Recent AI Service Invocations (No PII or Secrets Logged)
        </div>
        {data.recentUsage.length === 0 ? (
          <div className="p-5 text-[12px] text-[var(--text-muted)]">
            No AI service calls recorded in this server process yet. Trigger an interview turn, Research Assistant request, or Insights processing run to inspect live provider, latency, and token telemetry.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]/50 text-[11px] text-[var(--text-secondary)]">
                  <th className="px-4 py-2">Service</th>
                  <th className="px-4 py-2">Provider</th>
                  <th className="px-4 py-2">Model</th>
                  <th className="px-4 py-2">Mode</th>
                  <th className="px-4 py-2 text-right">Tokens</th>
                  <th className="px-4 py-2 text-right">Latency</th>
                  <th className="px-4 py-2">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {data.recentUsage.map((u, i) => (
                  <tr key={`${u.timestamp}-${i}`}>
                    <td className="px-4 py-2 font-medium">{u.service}</td>
                    <td className="px-4 py-2 font-mono uppercase text-[11px]">
                      {u.provider ?? (u.simulated ? "demo" : "openai")}
                    </td>
                    <td className="px-4 py-2 font-mono">{u.model}</td>
                    <td className="px-4 py-2">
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
                          ? "Fallback Live"
                          : "Live"}
                      </Badge>
                    </td>
                    <td className="px-4 py-2 text-right font-mono">
                      {u.totalTokens ?? u.promptTokens + u.completionTokens}
                    </td>
                    <td className="px-4 py-2 text-right font-mono">{u.latencyMs}ms</td>
                    <td className="px-4 py-2 text-[var(--text-muted)]">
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
