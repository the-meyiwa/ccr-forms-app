/**
 * Lightweight server-side API & database latency telemetry.
 * Records only route paths, query counts, and durations — NEVER PII, respondent text, or secrets.
 */

export interface ServerPerfRecord {
  route: string;
  totalMs: number;
  dbMs: number;
  queryCount: number;
  status: number;
  cacheHit: boolean;
  timestamp: string;
}

const MAX_SERVER_RECORDS = 100;
const recentServerMetrics: ServerPerfRecord[] = [];

export function recordServerMetric(entry: Omit<ServerPerfRecord, "timestamp">): void {
  recentServerMetrics.unshift({
    ...entry,
    totalMs: Math.round(entry.totalMs * 10) / 10,
    dbMs: Math.round(entry.dbMs * 10) / 10,
    timestamp: new Date().toISOString(),
  });
  if (recentServerMetrics.length > MAX_SERVER_RECORDS) {
    recentServerMetrics.pop();
  }
}

export function buildServerTimingHeader(params: {
  totalMs: number;
  dbMs?: number;
  queryCount?: number;
  cacheHit?: boolean;
}): string {
  const parts = [`total;dur=${(Math.round(params.totalMs * 10) / 10).toFixed(1)}`];
  if (params.dbMs !== undefined) {
    parts.push(`db;dur=${(Math.round(params.dbMs * 10) / 10).toFixed(1)}`);
  }
  if (params.queryCount !== undefined) {
    parts.push(`queries;desc="${params.queryCount}"`);
  }
  if (params.cacheHit) {
    parts.push(`cache;desc="hit"`);
  }
  return parts.join(", ");
}

export function getServerPerfSummary(): {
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
  recent: ServerPerfRecord[];
} {
  if (recentServerMetrics.length === 0) {
    return {
      sampleCount: 0,
      avgTotalMs: 0,
      p95TotalMs: 0,
      avgDbMs: 0,
      errorCount: 0,
      cacheHitRate: 0,
      byRoute: {},
      recent: [],
    };
  }

  let totalSum = 0;
  let dbSum = 0;
  let errorCount = 0;
  let cacheHits = 0;
  const totals: number[] = [];
  const routeMap: Record<
    string,
    { count: number; totalMs: number; maxMs: number; queries: number }
  > = {};

  for (const r of recentServerMetrics) {
    totalSum += r.totalMs;
    dbSum += r.dbMs;
    totals.push(r.totalMs);
    if (r.status >= 400) errorCount += 1;
    if (r.cacheHit) cacheHits += 1;

    const agg = routeMap[r.route] ?? { count: 0, totalMs: 0, maxMs: 0, queries: 0 };
    agg.count += 1;
    agg.totalMs += r.totalMs;
    agg.maxMs = Math.max(agg.maxMs, r.totalMs);
    agg.queries += r.queryCount;
    routeMap[r.route] = agg;
  }

  totals.sort((a, b) => a - b);
  const p95Idx = Math.min(totals.length - 1, Math.floor(totals.length * 0.95));

  const byRoute: Record<
    string,
    { count: number; avgMs: number; maxMs: number; avgQueries: number }
  > = {};
  for (const [k, v] of Object.entries(routeMap)) {
    byRoute[k] = {
      count: v.count,
      avgMs: Math.round((v.totalMs / v.count) * 10) / 10,
      maxMs: Math.round(v.maxMs * 10) / 10,
      avgQueries: Math.round((v.queries / v.count) * 10) / 10,
    };
  }

  return {
    sampleCount: recentServerMetrics.length,
    avgTotalMs: Math.round((totalSum / recentServerMetrics.length) * 10) / 10,
    p95TotalMs: Math.round(totals[p95Idx] * 10) / 10,
    avgDbMs: Math.round((dbSum / recentServerMetrics.length) * 10) / 10,
    errorCount,
    cacheHitRate: Math.round((cacheHits / recentServerMetrics.length) * 1000) / 10,
    byRoute,
    recent: recentServerMetrics.slice(0, 20),
  };
}
