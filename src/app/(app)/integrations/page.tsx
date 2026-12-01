"use client";

import React, { useEffect, useState } from "react";
import { Cpu, Database, CheckCircle2, AlertTriangle } from "lucide-react";
import { Badge, Skeleton } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/utils";

interface IntegrationsData {
  ai: {
    configured: boolean;
    baseUrl: string;
    model: string;
    timeoutMs: number;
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
    model: string;
    promptTokens: number;
    completionTokens: number;
    latencyMs: number;
    simulated: boolean;
    timestamp: string;
  }>;
}

export default function IntegrationsPage() {
  const [data, setData] = useState<IntegrationsData | null>(null);

  useEffect(() => {
    fetch("/api/workspace?view=integrations")
      .then((r) => r.json())
      .then(setData);
  }, []);

  if (!data) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 space-y-6">
      <div className="border-b border-[var(--border-primary)] pb-4">
        <h1 className="text-[24px] font-semibold tracking-tight">Integrations</h1>
        <p className="text-[13px] text-[var(--text-secondary)]">
          Server-side AI provider configuration, relational database status, and runtime telemetry. API credentials never touch client code.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[14px] font-semibold">
              <Cpu className="h-4 w-4 text-[#14B8A6]" /> AI Provider Layer
            </div>
            <Badge variant={data.ai.configured ? "green" : "amber"}>
              {data.ai.configured ? (
                <>
                  <CheckCircle2 className="h-3 w-3" /> Live LLM Connected
                </>
              ) : (
                <>
                  <AlertTriangle className="h-3 w-3" /> Demo Fallback Active
                </>
              )}
            </Badge>
          </div>
          <p className="text-[12px] text-[var(--text-secondary)]">
            Provider-agnostic OpenAI-compatible interface. Configure <code className="font-mono">AI_API_KEY</code>, <code className="font-mono">AI_BASE_URL</code>, and <code className="font-mono">AI_MODEL</code> in <code className="font-mono">.env.local</code> to activate live LLM calls across all AI services.
          </p>
          <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 p-3 font-mono text-[11px] space-y-1 text-[var(--text-secondary)]">
            <div>Base URL: {data.ai.baseUrl}</div>
            <div>Model: {data.ai.model}</div>
            <div>Timeout: {data.ai.timeoutMs}ms</div>
          </div>
        </section>

        <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[14px] font-semibold">
              <Database className="h-4 w-4" /> Relational Database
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
        </section>
      </div>

      <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
        <div className="border-b border-[var(--border-primary)] px-4 py-3 text-[14px] font-semibold">
          Recent AI Service Invocations (No PII Logged)
        </div>
        {data.recentUsage.length === 0 ? (
          <div className="p-5 text-[12px] text-[var(--text-muted)]">
            No AI service calls recorded in this server process yet. Trigger an interview turn, Research Assistant request, or Insights processing run to inspect live latency and token telemetry.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]/50 text-[11px] text-[var(--text-secondary)]">
                  <th className="px-4 py-2">Service</th>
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
                    <td className="px-4 py-2 font-mono">{u.model}</td>
                    <td className="px-4 py-2">
                      <Badge variant={u.simulated ? "amber" : "green"}>
                        {u.simulated ? "Simulated" : "Live"}
                      </Badge>
                    </td>
                    <td className="px-4 py-2 text-right font-mono">
                      {u.promptTokens + u.completionTokens}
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
