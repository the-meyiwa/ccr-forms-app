"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form-controls";
import { useToast } from "@/components/providers";

export default function SignUpPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "signup",
          name,
          email,
          password,
          workspaceName: workspaceName || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Unable to sign up");
      toast({ title: "Account created", variant: "success" });
      router.push("/onboarding");
      router.refresh();
    } catch (err) {
      toast({
        title: "Sign up failed",
        description: err instanceof Error ? err.message : "Please try again.",
        variant: "error",
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-primary)] px-4 py-12">
      <div className="w-full max-w-md rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-6">
        <div className="flex items-center gap-2 mb-5">
          <div className="flex h-6 w-6 items-center justify-center rounded bg-[var(--btn-primary-bg)] text-[10px] font-bold text-[var(--btn-primary-fg)]">
            CCR
          </div>
          <span className="text-[13px] font-semibold">CCR Forms</span>
        </div>

        <h1 className="text-[20px] font-semibold tracking-tight">Create your account</h1>
        <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
          Set up a private research workspace for forms, conversational interviews, and analysis.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <Label htmlFor="signup-name">Full name</Label>
            <Input
              id="signup-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Dr. Ada Lovelace"
            />
          </div>
          <div>
            <Label htmlFor="signup-ws">Organization or workspace name</Label>
            <Input
              id="signup-ws"
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              placeholder="e.g. Civic Research Institute"
            />
          </div>
          <div>
            <Label htmlFor="signup-email">Email</Label>
            <Input
              id="signup-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ada@institute.org"
            />
          </div>
          <div>
            <Label htmlFor="signup-password">Password (min. 6 characters)</Label>
            <Input
              id="signup-password"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />
          </div>
          <Button type="submit" className="w-full" loading={loading}>
            Create account & continue
          </Button>
        </form>

        <p className="mt-5 text-center text-[12px] text-[var(--text-secondary)]">
          Already have an account?{" "}
          <Link href="/" className="font-medium text-[var(--text-primary)] hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
