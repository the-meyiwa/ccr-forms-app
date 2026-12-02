"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { UserPlus, Shield, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Label } from "@/components/ui/form-controls";
import { Badge, Skeleton } from "@/components/ui/primitives";
import { useToast } from "@/components/providers";
import { formatDateTime } from "@/lib/utils";
import type { WorkspaceMember } from "@/types/domain";

interface AuditEntry {
  id: string;
  action: string;
  entity_type: string;
  user_name: string;
  created_at: string;
}

interface DirectoryResearcher {
  id: string;
  name: string;
  handle: string;
  affiliation: string;
}

export default function TeamPage() {
  const { toast } = useToast();
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [currentUserRole, setCurrentUserRole] = useState<string>("researcher");
  const [loading, setLoading] = useState(true);

  const [inviteMode, setInviteMode] = useState<"handle" | "email">("handle");
  const [handleSearch, setHandleSearch] = useState("");
  const [searchResults, setSearchResults] = useState<DirectoryResearcher[]>([]);
  const [selectedHandle, setSelectedHandle] = useState("");

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "researcher" | "analyst" | "viewer">("researcher");
  const [inviting, setInviting] = useState(false);

  const canManage = currentUserRole === "owner" || currentUserRole === "admin";

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/workspace?view=team");
      const j = await res.json();
      setMembers(j.members ?? []);
      setAuditLogs(j.auditLogs ?? []);
      if (j.currentUserRole) setCurrentUserRole(j.currentUserRole);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (inviteMode !== "handle" || handleSearch.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    const t = setTimeout(() => {
      fetch(
        `/api/directory?type=researchers&q=${encodeURIComponent(handleSearch.trim())}`
      )
        .then((r) => r.json())
        .then((j) => setSearchResults(j.researchers ?? []))
        .catch(() => {});
    }, 180);
    return () => clearTimeout(t);
  }, [handleSearch, inviteMode]);

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setInviting(true);
    try {
      const payload =
        inviteMode === "handle"
          ? { action: "invite_member", handle: selectedHandle || handleSearch, role }
          : { action: "invite_member", name: name || undefined, email, role };

      const res = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Invite failed");
      setName("");
      setEmail("");
      setHandleSearch("");
      setSelectedHandle("");
      setSearchResults([]);
      toast({ title: "Team member added", variant: "success" });
      load();
    } catch (err) {
      toast({
        title: "Could not add member",
        description: err instanceof Error ? err.message : "Try again",
        variant: "error",
      });
    } finally {
      setInviting(false);
    }
  }

  async function handleChangeRole(
    memberId: string,
    newRole: "admin" | "researcher" | "analyst" | "viewer"
  ) {
    const res = await fetch("/api/workspace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update_member_role", memberId, role: newRole }),
    });
    const j = await res.json();
    if (!res.ok) {
      toast({ title: j.error ?? "Role update failed", variant: "error" });
      return;
    }
    toast({ title: "Member role updated", variant: "success" });
    load();
  }

  async function handleRemove(m: WorkspaceMember) {
    if (!window.confirm(`Remove ${m.user_name} from this workspace?`)) return;
    const res = await fetch("/api/workspace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "remove_member", memberId: m.id }),
    });
    const j = await res.json();
    if (!res.ok) {
      toast({ title: j.error ?? "Could not remove member", variant: "error" });
      return;
    }
    toast({ title: "Member removed", variant: "success" });
    load();
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-6">
      <div className="border-b border-[var(--border-primary)] pb-4">
        <h1 className="text-[24px] font-semibold tracking-tight">Team & Audit Log</h1>
        <p className="text-[13px] text-[var(--text-secondary)]">
          Collaborate across workspaces by adding researchers via @handle or email, managing roles, and reviewing audit activity.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
            <div className="border-b border-[var(--border-primary)] px-4 py-3 text-[14px] font-semibold">
              Workspace Members ({members.length})
            </div>
            {loading ? (
              <div className="p-4">
                <Skeleton className="h-24 w-full" />
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {members.map((m) => (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[13px]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{m.user_name}</span>
                        {m.user_handle && (
                          <Link
                            href={`/r/${m.user_handle}`}
                            className="font-mono text-[11px] text-[var(--text-muted)] hover:underline"
                          >
                            @{m.user_handle}
                          </Link>
                        )}
                      </div>
                      <div className="text-[12px] text-[var(--text-secondary)]">
                        {m.user_email}
                        {m.user_affiliation ? ` · ${m.user_affiliation}` : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {m.role === "owner" || !canManage ? (
                        <Badge variant={m.role === "owner" ? "teal" : "neutral"}>
                          {m.role}
                        </Badge>
                      ) : (
                        <>
                          <Select
                            value={m.role}
                            onChange={(e) =>
                              handleChangeRole(
                                m.id,
                                e.target.value as "admin" | "researcher" | "analyst" | "viewer"
                              )
                            }
                            className="h-7 text-[12px] py-0 w-28"
                            aria-label={`Change role for ${m.user_name}`}
                          >
                            <option value="admin">admin</option>
                            <option value="researcher">researcher</option>
                            <option value="analyst">analyst</option>
                            <option value="viewer">viewer</option>
                          </Select>
                          <button
                            type="button"
                            onClick={() => handleRemove(m)}
                            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[#EF4444] cursor-pointer"
                            title="Remove member"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
            <div className="flex items-center gap-2 border-b border-[var(--border-primary)] px-4 py-3 text-[14px] font-semibold">
              <Shield className="h-4 w-4 text-[var(--text-secondary)]" />
              Workspace Audit Log
            </div>
            <div className="divide-y divide-[var(--border-subtle)] max-h-80 overflow-y-auto">
              {auditLogs.length === 0 ? (
                <div className="p-4 text-[12px] text-[var(--text-muted)]">
                  No workspace events recorded yet.
                </div>
              ) : (
                auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between px-4 py-2.5 text-[12px]"
                  >
                    <div>
                      <span className="font-mono font-medium">{log.action}</span>
                      <span className="ml-2 text-[var(--text-secondary)]">
                        by {log.user_name}
                      </span>
                    </div>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {formatDateTime(log.created_at)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <form
          onSubmit={handleInvite}
          className="lg:col-span-5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[14px] font-semibold">
              <UserPlus className="h-4 w-4" /> Add Collaborator
            </div>
            <div className="flex gap-1 text-[11px]">
              <button
                type="button"
                onClick={() => setInviteMode("handle")}
                className={`rounded px-2 py-0.5 cursor-pointer ${
                  inviteMode === "handle"
                    ? "bg-[var(--bg-hover)] font-medium"
                    : "text-[var(--text-muted)]"
                }`}
              >
                By @handle
              </button>
              <button
                type="button"
                onClick={() => setInviteMode("email")}
                className={`rounded px-2 py-0.5 cursor-pointer ${
                  inviteMode === "email"
                    ? "bg-[var(--bg-hover)] font-medium"
                    : "text-[var(--text-muted)]"
                }`}
              >
                By email
              </button>
            </div>
          </div>

          {!canManage && (
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 p-2.5 text-[12px] text-[var(--text-secondary)]">
              Only workspace owners or admins can add or modify collaborators.
            </div>
          )}

          {inviteMode === "handle" ? (
            <div className="space-y-2">
              <Label htmlFor="inv-handle">Search public researcher or enter @handle</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
                <Input
                  id="inv-handle"
                  disabled={!canManage}
                  value={handleSearch}
                  onChange={(e) => {
                    setHandleSearch(e.target.value);
                    setSelectedHandle("");
                  }}
                  placeholder="Search name or @handle..."
                  className="pl-8"
                />
              </div>
              {searchResults.length > 0 && (
                <div className="rounded border border-[var(--border-primary)] divide-y divide-[var(--border-subtle)] max-h-40 overflow-y-auto">
                  {searchResults.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        setSelectedHandle(r.handle);
                        setHandleSearch(`@${r.handle} (${r.name})`);
                        setSearchResults([]);
                      }}
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-[12px] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <div>
                        <div className="font-medium">{r.name}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          @{r.handle}
                          {r.affiliation ? ` · ${r.affiliation}` : ""}
                        </div>
                      </div>
                      <span className="text-[11px] text-[#14B8A6]">Select</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              <div>
                <Label htmlFor="inv-email">Email address</Label>
                <Input
                  id="inv-email"
                  type="email"
                  required
                  disabled={!canManage}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="collaborator@institution.edu"
                />
              </div>
              <div>
                <Label htmlFor="inv-name">Full name (if new to CCR Forms)</Label>
                <Input
                  id="inv-name"
                  disabled={!canManage}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full name"
                />
              </div>
            </>
          )}

          <div>
            <Label htmlFor="inv-role">Role</Label>
            <Select
              id="inv-role"
              disabled={!canManage}
              value={role}
              onChange={(e) =>
                setRole(e.target.value as "admin" | "researcher" | "analyst" | "viewer")
              }
            >
              <option value="researcher">Researcher</option>
              <option value="analyst">Analyst</option>
              <option value="admin">Admin</option>
              <option value="viewer">Viewer (Read-only)</option>
            </Select>
          </div>
          <Button
            type="submit"
            className="w-full"
            loading={inviting}
            disabled={!canManage}
          >
            Add to Workspace
          </Button>
        </form>
      </div>
    </div>
  );
}
