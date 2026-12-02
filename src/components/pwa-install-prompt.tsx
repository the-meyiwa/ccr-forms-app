"use client";

import React, { useEffect, useState } from "react";
import { Download, Share, PlusSquare, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const DISMISS_KEY = "ccr-pwa-install-dismissed";

export function PwaInstallPrompt({ compact = false }: { compact?: boolean }) {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isIosSafari, setIsIosSafari] = useState(false);
  const [isInstalled, setIsInstalled] = useState(true);
  const [dismissed, setDismissed] = useState(true);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    setIsInstalled(standalone);

    try {
      const wasDismissed = localStorage.getItem(DISMISS_KEY) === "1";
      setDismissed(wasDismissed);
    } catch {
      setDismissed(false);
    }

    const ua = window.navigator.userAgent;
    const isIos = /iPad|iPhone|iPod/.test(ua);
    const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
    setIsIosSafari(isIos && isSafari && !standalone);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const canShow = !isInstalled && !dismissed && (Boolean(deferredPrompt) || isIosSafari);

  function handleDismiss() {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // ignore
    }
  }

  async function handleInstall() {
    if (deferredPrompt) {
      setInstalling(true);
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === "accepted") {
          setIsInstalled(true);
        }
        setDeferredPrompt(null);
      } finally {
        setInstalling(false);
      }
      return;
    }

    if (isIosSafari) {
      setIosGuideOpen(true);
    }
  }

  if (!canShow) return null;

  return (
    <>
      <div
        className={
          compact
            ? "rounded-md border border-[var(--border-primary)] bg-[var(--bg-primary)] p-2.5 space-y-2"
            : "rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-3.5 space-y-2.5"
        }
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[12px] font-semibold text-[var(--text-primary)] leading-tight">
              Install CCR Forms
            </div>
            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)] leading-snug">
              Get quicker access to your research workspace.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors duration-[120ms] cursor-pointer"
            aria-label="Dismiss install prompt"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            variant="primary"
            size="xs"
            onClick={handleInstall}
            loading={installing}
            className="flex-1"
          >
            <Download className="h-3 w-3" />
            Install App
          </Button>
          <Button variant="ghost" size="xs" onClick={handleDismiss}>
            Not now
          </Button>
        </div>
      </div>

      <Dialog
        open={iosGuideOpen}
        onClose={() => setIosGuideOpen(false)}
        title="Install CCR Forms on iOS"
        description="Add CCR Forms to your Home Screen from Safari for quick standalone access."
        maxWidth="max-w-sm"
        footer={
          <Button size="sm" onClick={() => setIosGuideOpen(false)}>
            Got it
          </Button>
        }
      >
        <ol className="space-y-3 text-[13px] text-[var(--text-secondary)]">
          <li className="flex items-start gap-2.5">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[var(--border-primary)] bg-[var(--bg-secondary)] font-mono text-[11px] font-semibold text-[var(--text-primary)]">
              1
            </span>
            <span>
              Tap the <strong className="text-[var(--text-primary)]">Share</strong> button{" "}
              <Share className="inline h-3.5 w-3.5 align-text-bottom text-[var(--text-primary)]" /> in Safari&apos;s toolbar.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[var(--border-primary)] bg-[var(--bg-secondary)] font-mono text-[11px] font-semibold text-[var(--text-primary)]">
              2
            </span>
            <span>
              Scroll down and select{" "}
              <strong className="text-[var(--text-primary)]">Add to Home Screen</strong>{" "}
              <PlusSquare className="inline h-3.5 w-3.5 align-text-bottom text-[var(--text-primary)]" />.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[var(--border-primary)] bg-[var(--bg-secondary)] font-mono text-[11px] font-semibold text-[var(--text-primary)]">
              3
            </span>
            <span>
              Tap <strong className="text-[var(--text-primary)]">Add</strong> to install CCR Forms as a standalone app.
            </span>
          </li>
        </ol>
      </Dialog>
    </>
  );
}
