"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Sun, Moon, Monitor, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form-controls";
import { useTheme, useToast } from "@/components/providers";
import { cn } from "@/lib/utils";

export default function SettingsPage() {
  const router = useRouter();
  const { preference, setTheme } = useTheme();
  const { toast } = useToast();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [intendedUse, setIntendedUse] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/auth")
      .then((r) => r.json())
      .then((d) => {
        if (d.user) {
          setName(d.user.name ?? "");
          setEmail(d.user.email ?? "");
          setIntendedUse(d.user.intended_use ?? "");
        }
        if (d.workspace) {
          setWorkspaceName(d.workspace.name ?? "");
        }
      });
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_profile",
          name,
          intendedUse,
          workspaceName,
        }),
      });
      if (!res.ok) throw new Error();
      toast({ title: "Account & workspace settings saved", variant: "success" });
      router.refresh();
    } catch {
      toast({ title: "Could not save settings", variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  async function handleSignOut() {
    await fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "signout" }),
    });
    router.push("/");
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 space-y-6">
      <div className="border-b border-[var(--border-primary)] pb-4">
        <h1 className="text-[24px] font-semibold tracking-tight">Settings</h1>
        <p className="text-[13px] text-[var(--text-secondary)]">
          Manage your researcher profile, workspace identity, and visual appearance.
        </p>
      </div>

      {/* Theme Appearance */}
      <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-3">
        <div>
          <h2 className="text-[15px] font-semibold">Appearance</h2>
          <p className="text-[12px] text-[var(--text-secondary)]">
            Switch between monochromatic Light (black on white) and genuinely dark Dark (white on black) modes.
          </p>
        </div>
        <div className="grid grid-cols-3 gap-2.5">
          {[
            { id: "light" as const, label: "Light", icon: Sun },
            { id: "dark" as const, label: "Dark", icon: Moon },
            { id: "system" as const, label: "System", icon: Monitor },
          ].map((opt) => {
            const Icon = opt.icon;
            const active = preference === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTheme(opt.id)}
                className={cn(
                  "flex items-center justify-center gap-2 rounded-md border py-2.5 text-[13px] font-medium cursor-pointer transition-colors",
                  active
                    ? "border-[#14B8A6] bg-[#14B8A6]/10 text-[#0F766E] dark:text-[#2DD4BF]"
                    : "border-[var(--border-primary)] hover:bg-[var(--bg-secondary)]"
                )}
              >
                <Icon className="h-4 w-4" />
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Profile & Workspace */}
      <form
        onSubmit={handleSave}
        className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-4"
      >
        <h2 className="text-[15px] font-semibold">Profile & Workspace</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="set-name">Full name</Label>
            <Input
              id="set-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="set-email">Email</Label>
            <Input id="set-email" value={email} disabled />
          </div>
        </div>
        <div>
          <Label htmlFor="set-ws">Workspace name</Label>
          <Input
            id="set-ws"
            required
            value={workspaceName}
            onChange={(e) => setWorkspaceName(e.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="set-use">Intended research use</Label>
          <Input
            id="set-use"
            value={intendedUse}
            onChange={(e) => setIntendedUse(e.target.value)}
            placeholder="e.g. Academic & institutional research"
          />
        </div>
        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3">
          <Button variant="outline" size="sm" onClick={handleSignOut}>
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </Button>
          <Button type="submit" size="sm" loading={saving}>
            Save Changes
          </Button>
        </div>
      </form>
    </div>
  );
}
