"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form-controls";
import { useToast } from "@/components/providers";
import { BrandLogo } from "@/components/brand-logo";
import {
  AuthDivider,
  GoogleAuthButton,
  useOAuthErrorNotice,
} from "@/components/google-auth-button";

export default function SignUpPage() {
  const router = useRouter();
  const { toast } = useToast();
  useOAuthErrorNotice();
  const [name, setName] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [affiliation, setAffiliation] = useState("");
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
          affiliation: affiliation || undefined,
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
        <div className="mb-5 flex flex-col items-center text-center">
          <Link href="/" className="inline-flex items-center justify-center mb-4">
            <BrandLogo size="md" />
          </Link>
          <h1 className="text-[20px] font-semibold tracking-tight">Create your account</h1>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
            Set up your researcher account and initial workspace. You can create and switch between multiple workspaces anytime.
          </p>
        </div>

        <div className="mt-5">
          <GoogleAuthButton mode="signup" />
        </div>

        <AuthDivider label="or sign up with email" />

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label htmlFor="signup-name">Full name</Label>
            <Input
              id="signup-name"
              required
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your full name"
            />
          </div>
          <div>
            <Label htmlFor="signup-ws">Initial workspace name</Label>
            <Input
              id="signup-ws"
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              placeholder="e.g. Civic Research Institute"
            />
          </div>
          <div>
            <Label htmlFor="signup-affil">Affiliation / Institution (optional)</Label>
            <Input
              id="signup-affil"
              value={affiliation}
              onChange={(e) => setAffiliation(e.target.value)}
              placeholder="e.g. University Department or Independent"
            />
          </div>
          <div>
            <Label htmlFor="signup-email">Email</Label>
            <Input
              id="signup-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@institution.edu"
            />
          </div>
          <div>
            <Label htmlFor="signup-password">Password (min. 8 characters)</Label>
            <Input
              id="signup-password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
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
