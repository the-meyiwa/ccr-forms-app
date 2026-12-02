"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Sun,
  Moon,
  Monitor,
  LogOut,
  Plus,
  Globe,
  Lock,
  ExternalLink,
  Trash2,
  Check,
  Building2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label, Switch, Textarea } from "@/components/ui/form-controls";
import { Badge } from "@/components/ui/primitives";
import { useTheme, useToast } from "@/components/providers";
import { cn } from "@/lib/utils";
import type { Workspace } from "@/types/domain";

export default function SettingsPage() {
  const router = useRouter();
  const { preference, setTheme } = useTheme();
  const { toast } = useToast();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [handle, setHandle] = useState("");
  const [affiliation, setAffiliation] = useState("");
  const [bio, setBio] = useState("");
  const [researchInterests, setResearchInterests] = useState("");
  const [intendedUse, setIntendedUse] = useState("");
  const [isPublic, setIsPublic] = useState(true);

  const [activeWorkspace, setActiveWorkspace] = useState<Workspace | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceName, setWorkspaceName] = useState("");
  const [workspaceSlug, setWorkspaceSlug] = useState("");
  const [workspaceDesc, setWorkspaceDesc] = useState("");
  const [workspacePublic, setWorkspacePublic] = useState(true);

  const [saving, setSaving] = useState(false);
  const [savingWs, setSavingWs] = useState(false);

  // Create additional workspace inline
  const [newWsName, setNewWsName] = useState("");
  const [newWsDesc, setNewWsDesc] = useState("");
  const [newWsPublic, setNewWsPublic] = useState(true);
  const [creatingWs, setCreatingWs] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch("/api/auth");
    const d = await r.json();
    if (d.user) {
      setName(d.user.name ?? "");
      setEmail(d.user.email ?? "");
      setHandle(d.user.handle ?? "");
      setAffiliation(d.user.affiliation ?? "");
      setBio(d.user.bio ?? "");
      setResearchInterests(d.user.research_interests ?? "");
      setIntendedUse(d.user.intended_use ?? "");
      setIsPublic(Boolean(d.user.is_public));
    }
    if (d.workspace) {
      setActiveWorkspace(d.workspace);
      setWorkspaceName(d.workspace.name ?? "");
      setWorkspaceSlug(d.workspace.slug ?? "");
      setWorkspaceDesc(d.workspace.description ?? "");
      setWorkspacePublic(Boolean(d.workspace.is_public));
    }
    setWorkspaces(d.workspaces ?? []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_profile",
          name,
          handle: handle || undefined,
          affiliation,
          bio,
          researchInterests,
          intendedUse,
          isPublic,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Could not save profile");
      toast({ title: "Researcher profile saved", variant: "success" });
      await load();
      router.refresh();
    } catch (err) {
      toast({
        title: "Save failed",
        description: err instanceof Error ? err.message : "Could not save profile.",
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveWorkspace(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace) return;
    setSavingWs(true);
    try {
      const res = await fetch("/api/workspaces", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId: activeWorkspace.id,
          name: workspaceName,
          slug: workspaceSlug,
          description: workspaceDesc,
          isPublic: workspacePublic,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Could not update workspace");
      toast({ title: "Workspace settings saved", variant: "success" });
      await load();
      router.refresh();
    } catch (err) {
      toast({
        title: "Update failed",
        description: err instanceof Error ? err.message : "Could not update workspace.",
        variant: "error",
      });
    } finally {
      setSavingWs(false);
    }
  }

  async function handleCreateWorkspace(e: React.FormEvent) {
    e.preventDefault();
    if (!newWsName.trim()) return;
    setCreatingWs(true);
    try {
      const res = await fetch("/api/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          name: newWsName.trim(),
          description: newWsDesc.trim(),
          isPublic: newWsPublic,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Could not create workspace");
      setNewWsName("");
      setNewWsDesc("");
      setNewWsPublic(true);
      toast({
        title: "Workspace created",
        description: `Switched to "${j.workspace?.name}".`,
        variant: "success",
      });
      await load();
      router.refresh();
    } catch (err) {
      toast({
        title: "Creation failed",
        description: err instanceof Error ? err.message : "Try again.",
        variant: "error",
      });
    } finally {
      setCreatingWs(false);
    }
  }

  async function handleSwitchWorkspace(workspaceId: string) {
    const res = await fetch("/api/workspaces", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "switch", workspaceId }),
    });
    if (res.ok) {
      toast({ title: "Active workspace switched", variant: "success" });
      await load();
      router.refresh();
    }
  }

  async function handleDeleteWorkspace(ws: Workspace) {
    if (
      !window.confirm(
        `Delete workspace "${ws.name}" and all its projects and submissions? This cannot be undone.`
      )
    ) {
      return;
    }
    const res = await fetch(
      `/api/workspaces?workspaceId=${encodeURIComponent(ws.id)}`,
      { method: "DELETE" }
    );
    const j = await res.json();
    if (!res.ok) {
      toast({
        title: "Could not delete workspace",
        description: j.error ?? "Try again.",
        variant: "error",
      });
      return;
    }
    toast({ title: "Workspace deleted", variant: "success" });
    await load();
    router.refresh();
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

  const canEditActiveWs =
    activeWorkspace?.role === "owner" || activeWorkspace?.role === "admin";

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 space-y-6">
      <div className="border-b border-[var(--border-primary)] pb-4">
        <h1 className="text-[24px] font-semibold tracking-tight">Settings</h1>
        <p className="text-[13px] text-[var(--text-secondary)]">
          Manage your public researcher profile, multiple workspaces, directory visibility, and appearance.
        </p>
      </div>

      {/* Theme Appearance */}
      <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-3">
        <div>
          <h2 className="text-[15px] font-semibold">Appearance</h2>
          <p className="text-[12px] text-[var(--text-secondary)]">
            Switch between monochromatic Light (black on white) and Dark (white on black) modes.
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

      {/* Researcher Profile */}
      <form
        onSubmit={handleSaveProfile}
        className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold">Researcher Profile</h2>
          {handle && isPublic && (
            <Link
              href={`/r/${handle}`}
              className="inline-flex items-center gap-1 text-[12px] text-[#0F766E] dark:text-[#2DD4BF] hover:underline"
            >
              View public profile <ExternalLink className="h-3 w-3" />
            </Link>
          )}
        </div>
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
            <Label htmlFor="set-handle">Public handle (@handle)</Label>
            <Input
              id="set-handle"
              required
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
            />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="set-email">Account email (always private)</Label>
            <Input id="set-email" value={email} disabled />
          </div>
          <div>
            <Label htmlFor="set-affil">Institution / Affiliation</Label>
            <Input
              id="set-affil"
              value={affiliation}
              onChange={(e) => setAffiliation(e.target.value)}
              placeholder="University, Lab, or Organization"
            />
          </div>
        </div>
        <div>
          <Label htmlFor="set-interests">Research interests</Label>
          <Input
            id="set-interests"
            value={researchInterests}
            onChange={(e) => setResearchInterests(e.target.value)}
            placeholder="e.g. Education policy, Mixed-methods research, UX discovery"
          />
        </div>
        <div>
          <Label htmlFor="set-bio">Short bio</Label>
          <Textarea
            id="set-bio"
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Share your research focus for collaborators..."
            className="min-h-[68px]"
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
        <label className="flex items-center justify-between gap-3 rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)]/40 p-3 text-[12px]">
          <div>
            <div className="font-medium text-[var(--text-primary)]">
              Publicly searchable researcher profile
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Allows other researchers to find you in the CCR Forms Directory via name, @handle, affiliation, or interests. Your email is never exposed.
            </div>
          </div>
          <Switch checked={isPublic} onCheckedChange={setIsPublic} />
        </label>
        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3">
          <Button variant="outline" size="sm" onClick={handleSignOut}>
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </Button>
          <Button type="submit" size="sm" loading={saving}>
            Save Profile
          </Button>
        </div>
      </form>

      {/* Active Workspace Settings */}
      {activeWorkspace && (
        <form
          onSubmit={handleSaveWorkspace}
          className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold">Active Workspace Settings</h2>
              <p className="text-[12px] text-[var(--text-secondary)]">
                Currently editing <strong className="text-[var(--text-primary)]">{activeWorkspace.name}</strong> ({activeWorkspace.role}).
              </p>
            </div>
            {workspacePublic && workspaceSlug && (
              <Link
                href={`/w/${workspaceSlug}`}
                className="inline-flex items-center gap-1 text-[12px] text-[#0F766E] dark:text-[#2DD4BF] hover:underline"
              >
                Public page <ExternalLink className="h-3 w-3" />
              </Link>
            )}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="set-ws">Workspace name</Label>
              <Input
                id="set-ws"
                required
                disabled={!canEditActiveWs}
                value={workspaceName}
                onChange={(e) => setWorkspaceName(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="set-ws-slug">Workspace URL slug (/w/slug)</Label>
              <Input
                id="set-ws-slug"
                required
                disabled={!canEditActiveWs}
                value={workspaceSlug}
                onChange={(e) => setWorkspaceSlug(e.target.value)}
              />
            </div>
          </div>
          <div>
            <Label htmlFor="set-ws-desc">Workspace description</Label>
            <Textarea
              id="set-ws-desc"
              disabled={!canEditActiveWs}
              value={workspaceDesc}
              onChange={(e) => setWorkspaceDesc(e.target.value)}
              placeholder="Describe the mission or research domain of this workspace..."
              className="min-h-[64px]"
            />
          </div>
          <label className="flex items-center justify-between gap-3 rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)]/40 p-3 text-[12px]">
            <div>
              <div className="font-medium text-[var(--text-primary)]">
                Publicly searchable workspace
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                Lists this workspace and its published studies in the public directory. Drafts and respondent submissions always remain private.
              </div>
            </div>
            <Switch
              checked={workspacePublic}
              onCheckedChange={(v) => canEditActiveWs && setWorkspacePublic(v)}
            />
          </label>
          {canEditActiveWs && (
            <div className="flex justify-end border-t border-[var(--border-subtle)] pt-3">
              <Button type="submit" size="sm" loading={savingWs}>
                Save Workspace
              </Button>
            </div>
          )}
        </form>
      )}

      {/* Multi-Workspace Directory & Creation */}
      <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[15px] font-semibold flex items-center gap-1.5">
              <Building2 className="h-4 w-4" /> Your Workspaces ({workspaces.length})
            </h2>
            <p className="text-[12px] text-[var(--text-secondary)]">
              One account can own and collaborate across multiple independent workspaces.
            </p>
          </div>
        </div>

        <div className="divide-y divide-[var(--border-subtle)] rounded border border-[var(--border-primary)]">
          {workspaces.map((ws) => {
            const isCurrent = ws.id === activeWorkspace?.id;
            return (
              <div
                key={ws.id}
                className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-[13px]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{ws.name}</span>
                    {isCurrent && <Badge variant="teal">Active</Badge>}
                    <Badge variant="neutral">{ws.role ?? "member"}</Badge>
                    <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                      {ws.is_public ? (
                        <>
                          <Globe className="h-3 w-3" /> Public
                        </>
                      ) : (
                        <>
                          <Lock className="h-3 w-3" /> Private
                        </>
                      )}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    /w/{ws.slug} · {ws.project_count ?? 0} project
                    {(ws.project_count ?? 0) === 1 ? "" : "s"} · {ws.member_count ?? 1} member
                    {(ws.member_count ?? 1) === 1 ? "" : "s"}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {!isCurrent ? (
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => handleSwitchWorkspace(ws.id)}
                    >
                      Switch
                    </Button>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#14B8A6] px-2">
                      <Check className="h-3 w-3" /> Current
                    </span>
                  )}
                  {ws.role === "owner" && workspaces.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteWorkspace(ws)}
                      className="rounded p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[#EF4444] cursor-pointer"
                      title="Delete workspace"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <form
          onSubmit={handleCreateWorkspace}
          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 p-4 space-y-3"
        >
          <div className="text-[13px] font-semibold">Create another workspace</div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="add-ws-name">Workspace name</Label>
              <Input
                id="add-ws-name"
                required
                value={newWsName}
                onChange={(e) => setNewWsName(e.target.value)}
                placeholder="e.g. Clinical Outcomes Unit"
              />
            </div>
            <div>
              <Label htmlFor="add-ws-desc">Short description</Label>
              <Input
                id="add-ws-desc"
                value={newWsDesc}
                onChange={(e) => setNewWsDesc(e.target.value)}
                placeholder="Optional research scope..."
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
              <Switch checked={newWsPublic} onCheckedChange={setNewWsPublic} />
              <span>Publicly discoverable in directory</span>
            </label>
            <Button type="submit" size="sm" loading={creatingWs}>
              <Plus className="h-3.5 w-3.5" /> Create Workspace
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
