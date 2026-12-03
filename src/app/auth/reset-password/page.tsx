"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form-controls";
import { useToast } from "@/components/providers";
import { BrandLogo } from "@/components/brand-logo";

export default function ResetPasswordPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [step, setStep] = useState<"request" | "confirm">("request");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [devTokenHint, setDevTokenHint] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleRequest(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request_reset", email }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Request failed");
      if (data.devResetToken) {
        setDevTokenHint(data.devResetToken);
        setToken(data.devResetToken);
      }
      setStep("confirm");
      toast({ title: "Reset code ready", description: data.message, variant: "success" });
    } catch (err) {
      toast({
        title: "Error",
        description: err instanceof Error ? err.message : "Could not request reset.",
        variant: "error",
      });
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "confirm_reset", token, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Reset failed");
      toast({ title: "Password updated", description: "Sign in with your new password.", variant: "success" });
      router.push("/");
    } catch (err) {
      toast({
        title: "Reset failed",
        description: err instanceof Error ? err.message : "Invalid code.",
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
          <h1 className="text-[20px] font-semibold tracking-tight">Reset password</h1>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
            {step === "request"
              ? "Enter your account email to generate a reset verification code."
              : "Enter your verification code and choose a new password."}
          </p>
        </div>

        {step === "request" ? (
          <form onSubmit={handleRequest} className="mt-5 space-y-4">
            <div>
              <Label htmlFor="reset-email">Account email</Label>
              <Input
                id="reset-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@institution.edu"
              />
            </div>
            <Button type="submit" className="w-full" loading={loading}>
              Generate reset code
            </Button>
          </form>
        ) : (
          <form onSubmit={handleConfirm} className="mt-5 space-y-4">
            {devTokenHint && (
              <div className="rounded border border-[#14B8A6]/40 bg-[#14B8A6]/10 px-3 py-2 text-[12px]">
                Prototype local reset code:{" "}
                <span className="font-mono font-semibold">{devTokenHint}</span>
              </div>
            )}
            <div>
              <Label htmlFor="reset-code">Reset code</Label>
              <Input
                id="reset-code"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="CCR-XXXXXXXX"
              />
            </div>
            <div>
              <Label htmlFor="reset-pass">New password</Label>
              <Input
                id="reset-pass"
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 8 characters"
              />
            </div>
            <Button type="submit" className="w-full" loading={loading}>
              Update password
            </Button>
          </form>
        )}

        <div className="mt-5 text-center text-[12px]">
          <Link href="/" className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
            ← Back to sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
