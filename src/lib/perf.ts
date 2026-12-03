/**
 * Lightweight client-side performance telemetry for CCR Forms.
 * Tracks Web Vitals (FCP, LCP, INP, CLS), menu/interaction latency, and route transitions
 * using passive browser PerformanceObserver APIs with zero PII and negligible overhead.
 */

export interface InteractionMetric {
  name: string;
  durationMs: number;
  timestamp: string;
}

export interface ClientPerfSnapshot {
  fcpMs: number | null;
  lcpMs: number | null;
  inpMs: number | null;
  cls: number;
  interactions: InteractionMetric[];
  routeTransitions: InteractionMetric[];
}

const MAX_SAMPLES = 40;

const state: ClientPerfSnapshot = {
  fcpMs: null,
  lcpMs: null,
  inpMs: null,
  cls: 0,
  interactions: [],
  routeTransitions: [],
};

let initialized = false;

export function initClientPerfMonitoring(): void {
  if (initialized || typeof window === "undefined" || typeof PerformanceObserver === "undefined") {
    return;
  }
  initialized = true;

  // FCP
  try {
    const paintObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === "first-contentful-paint") {
          state.fcpMs = Math.round(entry.startTime * 10) / 10;
        }
      }
    });
    paintObs.observe({ type: "paint", buffered: true });
  } catch {
    // unsupported
  }

  // LCP
  try {
    const lcpObs = new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last) {
        state.lcpMs = Math.round(last.startTime * 10) / 10;
      }
    });
    lcpObs.observe({ type: "largest-contentful-paint", buffered: true });
  } catch {
    // unsupported
  }

  // CLS
  try {
    let clsValue = 0;
    const clsObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as Array<
        PerformanceEntry & { hadRecentInput?: boolean; value?: number }
      >) {
        if (!entry.hadRecentInput && typeof entry.value === "number") {
          clsValue += entry.value;
          state.cls = Math.round(clsValue * 10000) / 10000;
        }
      }
    });
    clsObs.observe({ type: "layout-shift", buffered: true });
  } catch {
    // unsupported
  }

  // INP (track worst event interaction duration)
  try {
    const inpObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as Array<
        PerformanceEntry & { interactionId?: number }
      >) {
        if (entry.interactionId && entry.duration > (state.inpMs ?? 0)) {
          state.inpMs = Math.round(entry.duration * 10) / 10;
        }
      }
    });
    inpObs.observe({ type: "event", buffered: true } as PerformanceObserverInit);
  } catch {
    // unsupported
  }

  // Expose read-only telemetry snapshot for internal inspection / profiling
  (window as Window & { __CCR_PERF__?: () => ClientPerfSnapshot }).__CCR_PERF__ =
    getClientPerfSnapshot;
}

export function recordInteractionPaint(name: string, startTimeMs: number): void {
  if (typeof window === "undefined") return;
  requestAnimationFrame(() => {
    const durationMs = Math.round((performance.now() - startTimeMs) * 10) / 10;
    state.interactions.unshift({
      name,
      durationMs,
      timestamp: new Date().toISOString(),
    });
    if (state.interactions.length > MAX_SAMPLES) {
      state.interactions.pop();
    }
  });
}

export function recordRouteTransition(route: string, durationMs: number): void {
  state.routeTransitions.unshift({
    name: route,
    durationMs: Math.round(durationMs * 10) / 10,
    timestamp: new Date().toISOString(),
  });
  if (state.routeTransitions.length > MAX_SAMPLES) {
    state.routeTransitions.pop();
  }
}

export function getClientPerfSnapshot(): ClientPerfSnapshot {
  return {
    fcpMs: state.fcpMs,
    lcpMs: state.lcpMs,
    inpMs: state.inpMs,
    cls: state.cls,
    interactions: [...state.interactions],
    routeTransitions: [...state.routeTransitions],
  };
}
