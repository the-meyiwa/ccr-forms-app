"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
  useMemo,
} from "react";
import { usePathname } from "next/navigation";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { X, CheckCircle2, AlertCircle, Info, AlertTriangle } from "lucide-react";
import { AppUpdateManager } from "@/components/app-update-manager";
import {
  initClientPerfMonitoring,
  recordInteractionPaint,
  recordRouteTransition,
} from "@/lib/perf";

type ThemePreference = "light" | "dark" | "system";
type ResolvedTheme = "light" | "dark";

interface ThemeContextValue {
  theme: ResolvedTheme;
  preference: ThemePreference;
  setTheme: (pref: ThemePreference) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "light",
  preference: "system",
  setTheme: () => {},
  toggleTheme: () => {},
});

export function useTheme() {
  return useContext(ThemeContext);
}

interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant?: "default" | "success" | "error" | "warning";
}

interface ToastContextValue {
  toast: (item: Omit<ToastItem, "id">) => void;
}

const ToastContext = createContext<ToastContextValue>({
  toast: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [preference, setPreference] = useState<ThemePreference>("system");
  const [theme, setResolvedTheme] = useState<ResolvedTheme>("light");
  const themeTransitionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const applyTheme = useCallback((pref: ThemePreference, animate = false) => {
    const prefersDark =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;
    const resolved: ResolvedTheme =
      pref === "system" ? (prefersDark ? "dark" : "light") : pref;
    setResolvedTheme(resolved);

    if (typeof document !== "undefined") {
      const root = document.documentElement;
      const reducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      if (animate && !reducedMotion) {
        root.classList.add("theme-transition");
        if (themeTransitionTimer.current) {
          clearTimeout(themeTransitionTimer.current);
        }
        themeTransitionTimer.current = setTimeout(() => {
          root.classList.remove("theme-transition");
        }, 320);
      }

      root.classList.toggle("dark", resolved === "dark");

      // Keep PWA/mobile browser status bar theme-color synchronized
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) {
        metaTheme.setAttribute("content", resolved === "dark" ? "#090909" : "#ffffff");
      }
    }
  }, []);

  useEffect(() => {
    const stored =
      (localStorage.getItem("ccr-theme") as ThemePreference | null) ?? "system";
    setPreference(stored);
    applyTheme(stored, false);

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = () => {
      const current =
        (localStorage.getItem("ccr-theme") as ThemePreference | null) ?? "system";
      if (current === "system") {
        applyTheme("system", true);
      }
    };
    media.addEventListener("change", listener);
    return () => {
      media.removeEventListener("change", listener);
      if (themeTransitionTimer.current) {
        clearTimeout(themeTransitionTimer.current);
      }
    };
  }, [applyTheme]);

  const setTheme = useCallback(
    (pref: ThemePreference) => {
      const startedAt = typeof performance !== "undefined" ? performance.now() : 0;
      setPreference(pref);
      try {
        localStorage.setItem("ccr-theme", pref);
      } catch {
        // ignore storage errors
      }
      applyTheme(pref, true);
      if (startedAt) {
        recordInteractionPaint("theme-toggle", startedAt);
      }
    },
    [applyTheme]
  );

  const toggleTheme = useCallback(() => {
    setTheme(theme === "dark" ? "light" : "dark");
  }, [theme, setTheme]);

  const value = useMemo(
    () => ({ theme, preference, setTheme, toggleTheme }),
    [theme, preference, setTheme, toggleTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/**
 * Isolated ToastProvider so toast state updates never re-render the app tree or ThemeContext consumers.
 */
function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toast = useCallback((item: Omit<ToastItem, "id">) => {
    const id = Math.random().toString(36).slice(2, 10);
    setToasts((prev) => [...prev.slice(-3), { ...item, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const contextValue = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      <div
        aria-live="polite"
        className="no-print fixed bottom-4 right-3 left-3 sm:left-auto sm:right-4 z-[100] flex sm:max-w-sm flex-col gap-2 pb-safe sm:pb-0 pointer-events-none"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className="ccr-toast-enter pointer-events-auto flex items-start gap-2.5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-[13px] shadow-sm"
          >
            {t.variant === "success" && (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#22C55E]" />
            )}
            {t.variant === "error" && (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
            )}
            {t.variant === "warning" && (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
            )}
            {(!t.variant || t.variant === "default") && (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#14B8A6]" />
            )}
            <div className="min-w-0 flex-1">
              <div className="font-medium text-[var(--text-primary)]">{t.title}</div>
              {t.description && (
                <div className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                  {t.description}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="rounded p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors duration-[110ms] cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function PerfMonitorBridge() {
  const pathname = usePathname();
  const prevPathRef = useRef<string | null>(null);
  const navStartRef = useRef<number>(0);

  useEffect(() => {
    initClientPerfMonitoring();
  }, []);

  useEffect(() => {
    // Capture click-to-route-change timings for internal link navigations
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.("a[href]");
      if (anchor) {
        navStartRef.current = performance.now();
      }
    };
    window.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, []);

  useEffect(() => {
    if (prevPathRef.current && prevPathRef.current !== pathname) {
      const from = prevPathRef.current;
      const started = navStartRef.current || performance.now();
      requestAnimationFrame(() => {
        const dur = performance.now() - started;
        if (dur >= 0 && dur < 15_000) {
          recordRouteTransition(`${from} -> ${pathname}`, dur);
        }
      });
    }
    prevPathRef.current = pathname;
  }, [pathname]);

  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            gcTime: 5 * 60_000,
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ToastProvider>
          <PerfMonitorBridge />
          {children}
          <AppUpdateManager />
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
