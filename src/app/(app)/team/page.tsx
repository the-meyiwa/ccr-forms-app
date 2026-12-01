"use client";

import React, { useEffect, useState, useCallback } from "react";
import { UserPlus, Shield } from "lucide-react";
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

export default function TeamPage() {
  const { toast } = useToast();
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "researcher" | "viewer">("researcher");
  const [inviting, setInviting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/workspace?view=team");
      const j = await res.json();
      setMembers(j.members ?? []);
      setAuditLogs(j.auditLogs ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setInviting(true);
    try {
      const res = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "invite_member", name, email, role }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Invite failed");
      setName("");
      setEmail("");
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

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-6">
      <div className="border-b border-[var(--border-primary)] pb-4">
        <h1 className="text-[24px] font-semibold tracking-tight">Team & Audit Log</h1>
        <p className="text-[13px] text-[var(--text-secondary)]">
          Manage workspace collaborators and review security-relevant workspace actions.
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
                    className="flex items-center justify-between px-4 py-3 text-[13px]"
                  >
                    <div>
                      <div className="font-medium">{m.user_name}</div>
                      <div className="text-[12px] text-[var(--text-secondary)]">
                        {m.user_email}
                      </div>
                    </div>
                    <Badge variant={m.role === "owner" ? "teal" : "neutral"}>
                      {m.role}
                    </Badge>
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
              {auditLogs.map((log) => (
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
              ))}
            </div>
          </div>
        </div>

        <form
          onSubmit={handleInvite}
          className="lg:col-span-5 rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-4"
        >
          <div className="flex items-center gap-2 text-[14px] font-semibold">
            <UserPlus className="h-4 w-4" /> Add Collaborator
          </div>
          <div>
            <Label htmlFor="inv-name">Full name</Label>
            <Input
              id="inv-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Dr. Maya Lin"
            />
          </div>
          <div>
            <Label htmlFor="inv-email">Email address</Label>
            <Input
              id="inv-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="maya@institution.edu"
            />
          </div>
          <div>
            <Label htmlFor="inv-role">Role</Label>
            <Select
              id="inv-role"
              value={role}
              onChange={(e) =>
                setRole(e.target.value as "admin" | "researcher" | "viewer")
              }
            >
              <option value="researcher">Researcher</option>
              <option value="admin">Admin</option>
              <option value="viewer">Viewer (Read-only)</option>
            </Select>
          </div>
          <Button type="submit" className="w-full" loading={inviting}>
            Add to Workspace
          </Button>
        </form>
      </div>
    </div>
  );
}
