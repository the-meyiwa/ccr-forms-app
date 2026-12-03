"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, MessageSquare, Compass, FileSearch, Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Switch, Textarea } from "@/components/ui/form-controls";
import { useToast } from "@/components/providers";
import { BrandLogo } from "@/components/brand-logo";

export default function OnboardingPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [affiliation, setAffiliation] = useState("");
  const [bio, setBio] = useState("");
  const [researchInterests, setResearchInterests] = useState("");
  const [isPublic, setIsPublic] = useState(true);
  const [workspaceName, setWorkspaceName] = useState("");
  const [workspaceDescription, setWorkspaceDescription] = useState("");
  const [workspaceIsPublic, setWorkspaceIsPublic] = useState(true);
  const [intendedUse, setIntendedUse] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch("/api/auth")
      .then((r) => r.json())
      .then((data) => {
        if (!data.authenticated) {
          router.replace("/");
          return;
        }
        if (data.user?.name) setName(data.user.name);
        if (data.user?.handle) setHandle(data.user.handle);
        if (data.user?.affiliation) setAffiliation(data.user.affiliation);
        if (data.user?.bio) setBio(data.user.bio);
        if (data.user?.research_interests) setResearchInterests(data.user.research_interests);
        if (typeof data.user?.is_public === "boolean") setIsPublic(data.user.is_public);
        if (data.user?.intended_use) setIntendedUse(data.user.intended_use);
        if (data.workspace?.name) setWorkspaceName(data.workspace.name);
        if (data.workspace?.description) setWorkspaceDescription(data.workspace.description);
        if (typeof data.workspace?.is_public === "boolean") {
          setWorkspaceIsPublic(data.workspace.is_public);
        }
      })
      .catch(() => {});
  }, [router]);

  async function handleComplete(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "onboarding",
          name,
          handle: handle || undefined,
          affiliation,
          bio,
          researchInterests,
          isPublic,
          workspaceName,
          workspaceDescription,
          workspaceIsPublic,
          intendedUse,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to save setup");
      toast({ title: "Workspace ready", variant: "success" });
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      toast({
        title: "Setup failed",
        description: err instanceof Error ? err.message : "Please check your inputs.",
        variant: "error",
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] px-4 py-12 flex items-center justify-center">
      <div className="w-full max-w-2xl space-y-6">
        <div className="flex items-center justify-center">
          <BrandLogo size="lg" />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)]/50 p-4">
            <MessageSquare className="h-4 w-4 text-[#14B8A6]" />
            <h2 className="mt-2 text-[13px] font-semibold">Conversational</h2>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              Collect structured responses through forms, adaptive AI interviews, or respondent choice.
            </p>
          </div>
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)]/50 p-4">
            <Compass className="h-4 w-4 text-[var(--text-primary)]" />
            <h2 className="mt-2 text-[13px] font-semibold">Contextual</h2>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              Follow-up probes adapt to what each person actually says while tracking coverage.
            </p>
          </div>
          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)]/50 p-4">
            <FileSearch className="h-4 w-4 text-[var(--text-primary)]" />
            <h2 className="mt-2 text-[13px] font-semibold">Research</h2>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              Original responses remain immutable and strictly separated from AI interpretations.
            </p>
          </div>
        </div>

        <form
          onSubmit={handleComplete}
          className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-6 space-y-4"
        >
          <div>
            <h1 className="text-[18px] font-semibold">Set up your researcher profile & workspace</h1>
            <p className="text-[13px] text-[var(--text-secondary)]">
              Configure your identity and initial workspace. You can create additional workspaces anytime from the sidebar.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="ob-name">Your name</Label>
              <Input
                id="ob-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your full name"
              />
            </div>
            <div>
              <Label htmlFor="ob-handle">Public handle</Label>
              <Input
                id="ob-handle"
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder="e.g. ada-lovelace"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="ob-affil">Institution / Affiliation (optional)</Label>
              <Input
                id="ob-affil"
                value={affiliation}
                onChange={(e) => setAffiliation(e.target.value)}
                placeholder="University, Lab, or Organization"
              />
            </div>
            <div>
              <Label htmlFor="ob-use">Intended use (optional)</Label>
              <Select
                id="ob-use"
                value={intendedUse}
                onChange={(e) => setIntendedUse(e.target.value)}
              >
                <option value="">Select primary research focus...</option>
                <option value="Academic & institutional research">
                  Academic & institutional research
                </option>
                <option value="Product & UX discovery">Product & UX discovery</option>
                <option value="Organizational & HR feedback">
                  Organizational & HR feedback
                </option>
                <option value="Public policy & civic consultation">
                  Public policy & civic consultation
                </option>
                <option value="Market & customer research">Market & customer research</option>
              </Select>
            </div>
          </div>

          <div>
            <Label htmlFor="ob-interests">Research interests (optional)</Label>
            <Input
              id="ob-interests"
              value={researchInterests}
              onChange={(e) => setResearchInterests(e.target.value)}
              placeholder="e.g. Higher education, Qualitative methods, Public health"
            />
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-4 space-y-3">
            <div>
              <Label htmlFor="ob-ws">Workspace name</Label>
              <Input
                id="ob-ws"
                required
                value={workspaceName}
                onChange={(e) => setWorkspaceName(e.target.value)}
                placeholder="Organization or lab workspace name"
              />
            </div>
            <div>
              <Label htmlFor="ob-ws-desc">Workspace description (optional)</Label>
              <Textarea
                id="ob-ws-desc"
                value={workspaceDescription}
                onChange={(e) => setWorkspaceDescription(e.target.value)}
                placeholder="Briefly describe the focus of this research workspace..."
                className="min-h-[60px]"
              />
            </div>
          </div>

          <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-secondary)]/40 p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold">
              <Globe className="h-3.5 w-3.5 text-[#14B8A6]" /> Directory Discoverability
            </div>
            <label className="flex items-center justify-between gap-3 text-[12px] text-[var(--text-secondary)]">
              <span>Make my researcher profile publicly searchable (email is never shown)</span>
              <Switch checked={isPublic} onCheckedChange={setIsPublic} />
            </label>
            <label className="flex items-center justify-between gap-3 text-[12px] text-[var(--text-secondary)]">
              <span>Make this workspace publicly searchable in the directory</span>
              <Switch checked={workspaceIsPublic} onCheckedChange={setWorkspaceIsPublic} />
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="submit" loading={loading}>
              Go to Dashboard
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
