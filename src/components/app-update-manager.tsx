"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { hasActiveWork, subscribeActiveWork } from "@/lib/active-work";
import {
  CLIENT_BUILD_ID,
  type AppVersionMetadata,
} from "@/lib/version";

const DEFER_KEY = "ccr-deferred-build-id";
const POLL_INTERVAL_MS = 5 * 60 * 1000;

export function AppUpdateManager() {
  const [availableUpdate, setAvailableUpdate] = useState<AppVersionMetadata | null>(
    null
  );
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [activeWorkPresent, setActiveWorkPresent] = useState(false);
  const [deferredBuildId, setDeferredBuildId] = useState<string | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [updating, setUpdating] = useState(false);
  const reloadingRef = useRef(false);

  useEffect(() => {
    setActiveWorkPresent(hasActiveWork());
    return subscribeActiveWork(() => setActiveWorkPresent(hasActiveWork()));
  }, []);

  useEffect(() => {
    try {
      setDeferredBuildId(sessionStorage.getItem(DEFER_KEY));
    } catch {
      // ignore
    }
  }, []);

  const checkServerVersion = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    try {
      const res = await fetch("/api/version", { cache: "no-store" });
      if (!res.ok) return;
      const meta = (await res.json()) as AppVersionMetadata;
      if (meta.buildId && meta.buildId !== CLIENT_BUILD_ID) {
        setAvailableUpdate(meta);
      }
    } catch {
      // ignore transient network errors
    }
  }, []);

  // Register Service Worker & listen for waiting updates + poll /api/version
  useEffect(() => {
    if (typeof window === "undefined") return;

    let regRef: ServiceWorkerRegistration | null = null;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then((reg) => {
          regRef = reg;
          if (reg.waiting) {
            setWaitingWorker(reg.waiting);
          }
          reg.addEventListener("updatefound", () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener("statechange", () => {
              if (
                installing.state === "installed" &&
                navigator.serviceWorker.controller
              ) {
                setWaitingWorker(installing);
                checkServerVersion();
              }
            });
          });
        })
        .catch(() => {
          // SW registration unsupported in some restricted contexts; version polling still works
        });

      const onControllerChange = () => {
        if (reloadingRef.current) return;
        // Only reload if the user explicitly initiated the update
        if (updating) {
          reloadingRef.current = true;
          window.location.reload();
        }
      };
      navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
      return () => {
        navigator.serviceWorker.removeEventListener(
          "controllerchange",
          onControllerChange
        );
        void regRef;
      };
    }
  }, [checkServerVersion, updating]);

  useEffect(() => {
    const initialTimer = setTimeout(() => {
      checkServerVersion();
    }, 6000);
    const interval = setInterval(checkServerVersion, POLL_INTERVAL_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        checkServerVersion();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [checkServerVersion]);

  const effectiveBuildId =
    availableUpdate?.buildId ?? (waitingWorker ? "sw-update" : null);

  const shouldShowBanner =
    Boolean(effectiveBuildId) &&
    effectiveBuildId !== deferredBuildId &&
    !activeWorkPresent;

  function handleLater() {
    if (!effectiveBuildId) return;
    setDeferredBuildId(effectiveBuildId);
    try {
      sessionStorage.setItem(DEFER_KEY, effectiveBuildId);
    } catch {
      // ignore
    }
  }

  function handleUpdateNow() {
    if (hasActiveWork()) return;
    setUpdating(true);
    try {
      sessionStorage.removeItem(DEFER_KEY);
    } catch {
      // ignore
    }

    if (waitingWorker) {
      waitingWorker.postMessage({ type: "SKIP_WAITING" });
      // Fallback reload if controllerchange doesn't fire within 1.2s
      setTimeout(() => {
        if (!reloadingRef.current) {
          reloadingRef.current = true;
          window.location.reload();
        }
      }, 1200);
    } else {
      reloadingRef.current = true;
      window.location.reload();
    }
  }

  if (!shouldShowBanner) return null;

  const hasNotes = Boolean(availableUpdate?.releaseNotes?.length);

  return (
    <>
      <div
        role="region"
        aria-label="Application update available"
        className="no-print ccr-toast-enter fixed bottom-4 left-3 right-3 sm:left-auto sm:right-4 z-[95] sm:w-[340px] rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-3.5 shadow-md pb-safe sm:pb-3.5"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5 min-w-0">
            <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-[#14B8A6]" />
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-[var(--text-primary)] leading-snug">
                A new version of CCR Forms is available.
              </div>
              <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                Updates and improvements are ready
                {availableUpdate?.version ? ` (v${availableUpdate.version})` : ""}.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLater}
            className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors duration-[120ms] cursor-pointer shrink-0"
            aria-label="Defer update"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <Button
            variant="ai"
            size="xs"
            onClick={handleUpdateNow}
            loading={updating}
          >
            Update now
          </Button>
          {hasNotes && (
            <Button
              variant="outline"
              size="xs"
              onClick={() => setNotesOpen(true)}
            >
              <Sparkles className="h-3 w-3" /> What&apos;s new
            </Button>
          )}
          <Button variant="ghost" size="xs" onClick={handleLater}>
            Later
          </Button>
        </div>
      </div>

      {hasNotes && availableUpdate && (
        <Dialog
          open={notesOpen}
          onClose={() => setNotesOpen(false)}
          title={`What's new in CCR Forms (v${availableUpdate.version})`}
          description="Changes included in this deployment."
          maxWidth="max-w-md"
          footer={
            <>
              <Button variant="outline" size="sm" onClick={() => setNotesOpen(false)}>
                Close
              </Button>
              <Button variant="ai" size="sm" onClick={handleUpdateNow} loading={updating}>
                Update now
              </Button>
            </>
          }
        >
          <ul className="space-y-2 text-[13px] text-[var(--text-secondary)]">
            {availableUpdate.releaseNotes.map((note, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[#14B8A6] shrink-0" />
                <span>{note}</span>
              </li>
            ))}
          </ul>
        </Dialog>
      )}
    </>
  );
}
