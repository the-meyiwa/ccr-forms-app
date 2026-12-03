"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  LayoutDashboard,
  FileText,
  FolderOpen,
  LayoutTemplate,
  Sparkles,
  Lightbulb,
  FileBarChart2,
  Users,
  UserCog,
  Plug,
  Settings,
  HelpCircle,
  Plus,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  Moon,
  Menu,
  X,
  LogOut,
  MessageSquare,
  SlidersHorizontal,
  ChevronsUpDown,
  Check,
  Globe,
  Lock,
  Building2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Switch, Textarea } from "@/components/ui/form-controls";
import { useTheme, useToast } from "@/components/providers";
import { BrandLogo } from "@/components/brand-logo";
import { PwaInstallPrompt } from "@/components/pwa-install-prompt";
import { recordInteractionPaint } from "@/lib/perf";
import type { CollectionMode, DefaultInterface, User, Workspace } from "@/types/domain";

interface AppShellProps {
  user: User;
  workspace: Workspace;
  workspaces: Workspace[];
  children: React.ReactNode;
}

const NAV_GROUPS = [
  {
    label: "WORKSPACE",
    items: [
      { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
      { href: "/forms", label: "All Forms", icon: FileText },
      { href: "/folders", label: "Folders", icon: FolderOpen },
      { href: "/templates", label: "Templates", icon: LayoutTemplate },
      { href: "/discover", label: "Discover", icon: Globe },
    ],
  },
  {
    label: "INTELLIGENCE",
    items: [
      { href: "/assistant", label: "Research Assistant", icon: Sparkles, accent: true },
      { href: "/insights", label: "Insights", icon: Lightbulb },
      { href: "/reports", label: "Reports", icon: FileBarChart2 },
    ],
  },
  {
    label: "MANAGEMENT",
    items: [
      { href: "/respondents", label: "Respondents", icon: Users },
      { href: "/team", label: "Team", icon: UserCog },
      { href: "/integrations", label: "Integrations", icon: Plug },
    ],
  },
];

/**
 * Isolated Create Workspace dialog so typing inside form inputs never re-renders the AppShell or page children.
 */
const CreateWorkspaceDialog = React.memo(function CreateWorkspaceDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [wsName, setWsName] = useState("");
  const [wsDesc, setWsDesc] = useState("");
  const [wsPublic, setWsPublic] = useState(true);
  const [creatingWs, setCreatingWs] = useState(false);

  async function handleCreateWorkspace(e: React.FormEvent) {
    e.preventDefault();
    if (!wsName.trim()) return;
    setCreatingWs(true);
    try {
      const res = await fetch("/api/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          name: wsName.trim(),
          description: wsDesc.trim(),
          isPublic: wsPublic,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not create workspace");
      onClose();
      setWsName("");
      setWsDesc("");
      setWsPublic(true);
      queryClient.clear();
      toast({
        title: "Workspace created",
        description: `Now active in "${data.workspace?.name}".`,
        variant: "success",
      });
      router.push("/dashboard");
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

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Create new workspace"
      description="Organize separate research labs, client engagements, or institutional departments under one account."
      maxWidth="max-w-md"
    >
      <form onSubmit={handleCreateWorkspace} className="space-y-4">
        <div>
          <Label htmlFor="new-ws-name">Workspace name</Label>
          <Input
            id="new-ws-name"
            required
            value={wsName}
            onChange={(e) => setWsName(e.target.value)}
            placeholder="e.g. Health Policy Lab"
          />
        </div>
        <div>
          <Label htmlFor="new-ws-desc">Description (optional)</Label>
          <Textarea
            id="new-ws-desc"
            value={wsDesc}
            onChange={(e) => setWsDesc(e.target.value)}
            placeholder="What research topics does this workspace cover?"
            className="min-h-[64px]"
          />
        </div>
        <label className="flex items-center justify-between gap-3 rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)]/40 p-3 text-[12px]">
          <div>
            <div className="font-medium text-[var(--text-primary)]">
              Publicly searchable workspace
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Allow researchers and respondents to discover this workspace and its published studies in the public directory.
            </div>
          </div>
          <Switch checked={wsPublic} onCheckedChange={setWsPublic} />
        </label>
        <div className="flex items-center justify-end gap-2 border-t border-[var(--border-primary)] pt-3">
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" loading={creatingWs}>
            Create Workspace
          </Button>
        </div>
      </form>
    </Dialog>
  );
});

/**
 * Isolated Create Project dialog so typing inside form inputs never re-renders the AppShell or page children.
 */
const CreateProjectDialog = React.memo(function CreateProjectDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newFolder, setNewFolder] = useState("");
  const [newMode, setNewMode] = useState<CollectionMode>("form_only");
  const [newDefaultIface, setNewDefaultIface] = useState<DefaultInterface>("form");
  const [creating, setCreating] = useState(false);

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setCreating(true);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle.trim(),
          description: newDesc.trim(),
          folder_name: newFolder.trim() || null,
          collection_mode: newMode,
          default_interface:
            newMode === "conversational_only"
              ? "conversational"
              : newMode === "form_only"
              ? "form"
              : newDefaultIface,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not create project");
      onClose();
      setNewTitle("");
      setNewDesc("");
      setNewFolder("");
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      toast({ title: "Project created", description: data.project.title, variant: "success" });
      router.push(`/projects/${data.project.id}?tab=builder`);
      router.refresh();
    } catch (err) {
      toast({
        title: "Creation failed",
        description: err instanceof Error ? err.message : "Try again.",
        variant: "error",
      });
    } finally {
      setCreating(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Create new collection project"
      description="Start with a traditional form, an adaptive conversational study, or let respondents choose."
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleCreateProject} className="space-y-4">
        <div>
          <Label htmlFor="new-proj-title">Project title</Label>
          <Input
            id="new-proj-title"
            required
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="e.g. Post-Onboarding Usability Study"
          />
        </div>
        <div>
          <Label htmlFor="new-proj-desc">Research description (optional)</Label>
          <Textarea
            id="new-proj-desc"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Briefly describe what this study aims to understand..."
            className="min-h-[64px]"
          />
        </div>
        <div>
          <Label htmlFor="new-proj-folder">Folder (optional)</Label>
          <Input
            id="new-proj-folder"
            value={newFolder}
            onChange={(e) => setNewFolder(e.target.value)}
            placeholder="e.g. Higher Education, Product Research"
          />
        </div>

        <div>
          <Label>Collection mode</Label>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {[
              {
                id: "form_only" as const,
                label: "Form only",
                desc: "Structured questions",
                icon: FileText,
              },
              {
                id: "conversational_only" as const,
                label: "Conversational",
                desc: "Adaptive AI interview",
                icon: MessageSquare,
              },
              {
                id: "both" as const,
                label: "Respondent choice",
                desc: "Form + AI interview",
                icon: SlidersHorizontal,
              },
            ].map((opt) => {
              const Icon = opt.icon;
              const active = newMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setNewMode(opt.id)}
                  className={cn(
                    "rounded-md border p-2.5 text-left transition-colors duration-[110ms] cursor-pointer",
                    active
                      ? "border-[#14B8A6] bg-[#14B8A6]/5"
                      : "border-[var(--border-primary)] hover:bg-[var(--bg-secondary)]"
                  )}
                >
                  <Icon
                    className={cn(
                      "h-4 w-4",
                      active ? "text-[#14B8A6]" : "text-[var(--text-secondary)]"
                    )}
                  />
                  <div className="mt-1.5 text-[12px] font-medium">{opt.label}</div>
                  <div className="text-[11px] text-[var(--text-secondary)]">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {newMode === "both" && (
          <div>
            <Label>Default interface shown first</Label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setNewDefaultIface("form")}
                className={cn(
                  "flex-1 rounded border px-3 py-1.5 text-[12px] font-medium cursor-pointer",
                  newDefaultIface === "form"
                    ? "border-[var(--text-primary)] bg-[var(--bg-secondary)]"
                    : "border-[var(--border-primary)] text-[var(--text-secondary)]"
                )}
              >
                Traditional Form
              </button>
              <button
                type="button"
                onClick={() => setNewDefaultIface("conversational")}
                className={cn(
                  "flex-1 rounded border px-3 py-1.5 text-[12px] font-medium cursor-pointer",
                  newDefaultIface === "conversational"
                    ? "border-[#14B8A6] bg-[#14B8A6]/10 text-[#0F766E] dark:text-[#2DD4BF]"
                    : "border-[var(--border-primary)] text-[var(--text-secondary)]"
                )}
              >
                Conversational Interview
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-primary)] pt-3">
          <Link
            href="/assistant"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Or generate with Research Assistant
          </Link>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" loading={creating}>
              Create Project
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
});

export function AppShell({ user, workspace, workspaces, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { theme, toggleTheme } = useTheme();
  const { toast } = useToast();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileMounted, setMobileMounted] = useState(false);
  const [mobileVisible, setMobileVisible] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createWsOpen, setCreateWsOpen] = useState(false);

  // Pre-mounted Workspace Switcher dropdown state for instant (<16ms) open
  const [wsMenuOpen, setWsMenuOpen] = useState(false);
  const [switchingWs, setSwitchingWs] = useState(false);
  const wsDesktopRef = useRef<HTMLDivElement>(null);
  const wsMobileRef = useRef<HTMLDivElement>(null);

  const openMobileDrawer = useCallback(() => {
    const t0 = performance.now();
    setMobileOpen(true);
    recordInteractionPaint("mobile-drawer-open", t0);
  }, []);

  const toggleWorkspaceMenu = useCallback(() => {
    const t0 = performance.now();
    setWsMenuOpen((o) => {
      if (!o) recordInteractionPaint("workspace-switcher-open", t0);
      return !o;
    });
  }, []);

  const openCreateModal = useCallback(() => {
    const t0 = performance.now();
    setCreateOpen(true);
    recordInteractionPaint("create-project-dialog", t0);
  }, []);

  const handleToggleTheme = useCallback(() => {
    const t0 = performance.now();
    toggleTheme();
    recordInteractionPaint("theme-toggle", t0);
  }, [toggleTheme]);

  // 120Hz-smooth mobile drawer mount/exit lifecycle (double-rAF enter + transitionend & fallback exit)
  useEffect(() => {
    if (mobileOpen) {
      setMobileMounted(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setMobileVisible(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        if (raf2) cancelAnimationFrame(raf2);
      };
    } else {
      setMobileVisible(false);
      const timer = setTimeout(() => setMobileMounted(false), 280);
      return () => clearTimeout(timer);
    }
  }, [mobileOpen]);

  // Lock background scroll cleanly & restore scroll position when mobile drawer closes
  useEffect(() => {
    if (!mobileMounted) return;
    const scrollY = window.scrollY;
    const prevOverflow = document.body.style.overflow;
    const prevPosition = document.body.style.position;
    const prevTop = document.body.style.top;
    const prevWidth = document.body.style.width;

    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
      document.body.style.position = prevPosition;
      document.body.style.top = prevTop;
      document.body.style.width = prevWidth;
      window.scrollTo(0, scrollY);
    };
  }, [mobileMounted]);

  useEffect(() => {
    if (!wsMenuOpen) return;
    function handleOutside(e: MouseEvent | TouchEvent) {
      const target = e.target as Node;
      const inDesktop = wsDesktopRef.current?.contains(target);
      const inMobile = wsMobileRef.current?.contains(target);
      if (!inDesktop && !inMobile) {
        setWsMenuOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setWsMenuOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside, { passive: true });
    window.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
      window.removeEventListener("keydown", handleKey);
    };
  }, [wsMenuOpen]);

  async function handleSignOut() {
    await fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "signout" }),
    });
    queryClient.clear();
    router.push("/");
    router.refresh();
  }

  async function handleSwitchWorkspace(workspaceId: string) {
    if (workspaceId === workspace.id) {
      setWsMenuOpen(false);
      return;
    }
    setSwitchingWs(true);
    try {
      const res = await fetch("/api/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "switch", workspaceId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to switch workspace");
      setWsMenuOpen(false);
      setMobileOpen(false);
      // Clear cached workspace data so stale authorization/records never leak across workspaces
      queryClient.clear();
      toast({
        title: `Switched to ${data.workspace?.name ?? "workspace"}`,
        variant: "success",
      });
      if (pathname.startsWith("/projects/")) {
        router.push("/dashboard");
      }
      router.refresh();
    } catch (err) {
      toast({
        title: "Switch failed",
        description: err instanceof Error ? err.message : "Could not switch workspace.",
        variant: "error",
      });
    } finally {
      setSwitchingWs(false);
    }
  }

  const sidebarContent = (isMobile = false) => (
    <div className="flex h-full flex-col bg-[var(--bg-sidebar)] text-[var(--text-primary)]">
      {/* Brand + Collapse */}
      <div
        className={cn(
          "flex h-13 items-center border-b border-[var(--border-primary)]",
          collapsed && !isMobile ? "justify-center px-2" : "justify-between px-3.5"
        )}
      >
        <Link
          href="/dashboard"
          className="inline-flex items-center justify-center leading-none min-w-0"
          onClick={() => isMobile && setMobileOpen(false)}
          aria-label="CCR Forms Dashboard"
        >
          {collapsed && !isMobile ? (
            <BrandLogo variant="badge" size="md" />
          ) : (
            <BrandLogo size="sm" />
          )}
        </Link>
        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded-md p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors duration-[120ms] cursor-pointer"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        ) : !collapsed ? (
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            className="rounded-md p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors duration-[120ms] cursor-pointer"
            aria-label="Collapse sidebar"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {/* Expand control centered cleanly when collapsed */}
      {collapsed && !isMobile && (
        <div className="flex justify-center border-b border-[var(--border-primary)] py-1.5">
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors duration-[120ms] cursor-pointer"
            aria-label="Expand sidebar"
            title="Expand sidebar"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Multi-Workspace Switcher (Pre-mounted GPU-composited dropdown for sub-16ms open) */}
      {(!collapsed || isMobile) && (
        <div
          className="relative border-b border-[var(--border-subtle)] px-2.5 py-2"
          ref={isMobile ? wsMobileRef : wsDesktopRef}
        >
          <button
            type="button"
            onClick={toggleWorkspaceMenu}
            disabled={switchingWs}
            aria-expanded={wsMenuOpen}
            aria-haspopup="menu"
            className="flex w-full min-h-[38px] items-center justify-between gap-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-primary)] px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] transition-colors duration-[110ms] cursor-pointer"
            aria-label="Switch workspace"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
              <div className="min-w-0">
                <div className="truncate text-[12px] font-medium leading-tight">
                  {workspace.name}
                </div>
                <div className="truncate text-[10px] text-[var(--text-muted)] leading-tight">
                  {workspaces.length} workspace{workspaces.length === 1 ? "" : "s"} ·{" "}
                  {workspace.is_public ? "Public" : "Private"}
                </div>
              </div>
            </div>
            <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
          </button>

          <div
            role="menu"
            aria-hidden={!wsMenuOpen}
            data-state={wsMenuOpen ? "open" : "closed"}
            className="ccr-menu-panel absolute left-2.5 right-2.5 top-[calc(100%-2px)] z-50 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] shadow-md py-1"
          >
            <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Switch Workspace
            </div>
            <div className="max-h-52 overflow-y-auto">
              {workspaces.map((ws) => {
                const isActive = ws.id === workspace.id;
                return (
                  <button
                    key={ws.id}
                    type="button"
                    tabIndex={wsMenuOpen ? 0 : -1}
                    onClick={() => handleSwitchWorkspace(ws.id)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[12px] hover:bg-[var(--bg-hover)] transition-colors duration-[100ms] cursor-pointer",
                      isActive && "bg-[var(--bg-secondary)] font-medium"
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate">{ws.name}</span>
                        {ws.is_public ? (
                          <Globe className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                        ) : (
                          <Lock className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                        )}
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {ws.role ?? "member"} · {ws.project_count ?? 0} project
                        {(ws.project_count ?? 0) === 1 ? "" : "s"}
                      </div>
                    </div>
                    {isActive && <Check className="h-3.5 w-3.5 shrink-0 text-[#14B8A6]" />}
                  </button>
                );
              })}
            </div>
            <div className="mt-1 border-t border-[var(--border-subtle)] pt-1 px-1">
              <button
                type="button"
                tabIndex={wsMenuOpen ? 0 : -1}
                onClick={() => {
                  setWsMenuOpen(false);
                  setCreateWsOpen(true);
                }}
                className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-[12px] font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> New workspace
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Prominent Create New Action */}
      <div className="p-3">
        <Button
          onClick={() => {
            openCreateModal();
            if (isMobile) setMobileOpen(false);
          }}
          className={cn("w-full", collapsed && !isMobile ? "px-0" : "justify-start")}
          size="sm"
          title="Create New Project"
        >
          <Plus className="h-3.5 w-3.5 shrink-0" />
          {(!collapsed || isMobile) && <span>Create New</span>}
        </Button>
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 overflow-y-auto px-2 pb-3 space-y-5" aria-label="Main navigation">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            {(!collapsed || isMobile) && (
              <div className="px-2 pb-1.5 text-[10px] font-semibold tracking-wider text-[var(--text-muted)]">
                {group.label}
              </div>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active =
                  pathname === item.href ||
                  (item.href !== "/dashboard" && pathname.startsWith(item.href));
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={true}
                    onClick={() => isMobile && setMobileOpen(false)}
                    title={collapsed && !isMobile ? item.label : undefined}
                    className={cn(
                      "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] transition-colors duration-[100ms]",
                      active
                        ? "bg-[var(--bg-hover)] font-medium text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)]",
                      collapsed && !isMobile && "justify-center px-0"
                    )}
                  >
                    <Icon
                      className={cn(
                        "h-4 w-4 shrink-0",
                        item.accent ? "text-[#14B8A6]" : active ? "text-[var(--text-primary)]" : ""
                      )}
                    />
                    {(!collapsed || isMobile) && (
                      <span className="truncate">{item.label}</span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom Navigation */}
      <div className="border-t border-[var(--border-primary)] p-2 space-y-1">
        {(!collapsed || isMobile) && (
          <div className="pb-1">
            <PwaInstallPrompt compact />
          </div>
        )}
        <Link
          href="/settings"
          prefetch={true}
          onClick={() => isMobile && setMobileOpen(false)}
          title={collapsed && !isMobile ? "Settings" : undefined}
          className={cn(
            "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] transition-colors duration-[100ms]",
            pathname.startsWith("/settings")
              ? "bg-[var(--bg-hover)] font-medium text-[var(--text-primary)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)]",
            collapsed && !isMobile && "justify-center px-0"
          )}
        >
          <Settings className="h-4 w-4 shrink-0" />
          {(!collapsed || isMobile) && <span>Settings</span>}
        </Link>
        <Link
          href="/help"
          prefetch={true}
          onClick={() => isMobile && setMobileOpen(false)}
          title={collapsed && !isMobile ? "Help" : undefined}
          className={cn(
            "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] transition-colors duration-[100ms]",
            pathname.startsWith("/help")
              ? "bg-[var(--bg-hover)] font-medium text-[var(--text-primary)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)]",
            collapsed && !isMobile && "justify-center px-0"
          )}
        >
          <HelpCircle className="h-4 w-4 shrink-0" />
          {(!collapsed || isMobile) && <span>Help</span>}
        </Link>

        {/* User profile + Theme toggle + Sign out */}
        <div
          className={cn(
            "mt-2 flex items-center justify-between gap-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-primary)] px-2 py-1.5",
            collapsed && !isMobile && "flex-col py-2"
          )}
        >
          <Link
            href="/settings"
            className="flex min-w-0 items-center gap-2"
            title={`${user.name} (@${user.handle})`}
          >
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[11px] font-semibold">
              {user.name.slice(0, 1).toUpperCase()}
            </div>
            {(!collapsed || isMobile) && (
              <div className="min-w-0">
                <div className="truncate text-[12px] font-medium leading-tight">
                  {user.name}
                </div>
                <div className="truncate text-[11px] text-[var(--text-muted)] leading-tight">
                  @{user.handle}
                </div>
              </div>
            )}
          </Link>
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={handleToggleTheme}
              className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors duration-[100ms] cursor-pointer"
              aria-label="Toggle theme"
              title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
            >
              {theme === "dark" ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[#EF4444] transition-colors duration-[100ms] cursor-pointer"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)]">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "no-print hidden md:flex md:flex-col md:fixed md:inset-y-0 md:left-0 z-30 border-r border-[var(--border-primary)]",
          collapsed ? "w-[60px]" : "w-[232px]"
        )}
        style={{ contain: "layout style" }}
      >
        {sidebarContent(false)}
      </aside>

      {/* Mobile Navigation Drawer — 120Hz-smooth GPU transform with guaranteed completion */}
      {mobileMounted && (
        <div
          className="no-print fixed inset-0 z-50 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
        >
          <div
            data-state={mobileVisible ? "open" : "closed"}
            className="ccr-drawer-backdrop fixed inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside
            data-state={mobileVisible ? "open" : "closed"}
            onTransitionEnd={(e) => {
              if (e.target === e.currentTarget && !mobileOpen) {
                setMobileMounted(false);
              }
            }}
            className="ccr-drawer-panel fixed inset-y-0 left-0 w-[min(82vw,280px)] border-r border-[var(--border-primary)] bg-[var(--bg-sidebar)] shadow-xl pb-safe"
          >
            {sidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Content Wrapper */}
      <div
        className={cn(
          "flex flex-1 flex-col min-w-0",
          collapsed ? "md:pl-[60px]" : "md:pl-[232px]"
        )}
      >
        {/* Mobile Header — 3-column grid keeps the CCR logo mathematically centered */}
        <header className="no-print sticky top-0 z-20 grid h-12 grid-cols-[1fr_auto_1fr] items-center border-b border-[var(--border-primary)] bg-[var(--bg-primary)] px-3 pt-safe md:hidden">
          <button
            type="button"
            onClick={openMobileDrawer}
            className="justify-self-start flex h-9 w-9 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors duration-[120ms] cursor-pointer"
            aria-label="Open menu"
          >
            <Menu className="h-4 w-4" />
          </button>
          <Link
            href="/dashboard"
            aria-label="CCR Forms Dashboard"
            className="justify-self-center inline-flex items-center justify-center leading-none"
          >
            <BrandLogo size="sm" />
          </Link>
          <div className="justify-self-end flex items-center gap-1">
            <button
              type="button"
              onClick={handleToggleTheme}
              className="flex h-9 w-9 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors duration-[120ms] cursor-pointer"
              aria-label="Toggle theme"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <Button size="xs" onClick={openCreateModal}>
              <Plus className="h-3.5 w-3.5" />
              New
            </Button>
          </div>
        </header>

        {/* Keying main by active workspace.id guarantees fresh workspace-scoped client state on switch */}
        <main key={workspace.id} className="ccr-page-enter flex-1 min-w-0 pb-safe md:pb-0">
          {children}
        </main>
      </div>

      {/* Isolated Modal Dialogs */}
      <CreateWorkspaceDialog open={createWsOpen} onClose={() => setCreateWsOpen(false)} />
      <CreateProjectDialog open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  );
}
