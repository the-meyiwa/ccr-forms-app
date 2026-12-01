"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { Copy, Trash2, Code, Mail, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea, Label, Switch } from "@/components/ui/form-controls";
import { useToast } from "@/components/providers";
import { cn } from "@/lib/utils";
import type { FullProjectData } from "@/lib/db/projects";
import type { CollectionMode, DefaultInterface, ProjectStatus } from "@/types/domain";

export function SettingsTab({
  data,
  onRefresh,
}: {
  data: FullProjectData;
  onRefresh: () => void;
}) {
  const router = useRouter();
  const { toast } = useToast();

  const [status, setStatus] = useState<ProjectStatus>(data.project.status);
  const [folderName, setFolderName] = useState(data.project.folder_name ?? "");
  const [collectionMode, setCollectionMode] = useState<CollectionMode>(
    data.project.collection_mode
  );
  const [defaultInterface, setDefaultInterface] = useState<DefaultInterface>(
    data.project.default_interface
  );

  const [confirmationMessage, setConfirmationMessage] = useState(
    data.settings.confirmation_message
  );
  const [consentRequired, setConsentRequired] = useState(data.settings.consent_required);
  const [consentText, setConsentText] = useState(data.settings.consent_text);
  const [aiDisclosureText, setAiDisclosureText] = useState(
    data.settings.ai_disclosure_text
  );
  const [allowAnonymous, setAllowAnonymous] = useState(data.settings.allow_anonymous);
  const [requireAuth, setRequireAuth] = useState(data.settings.require_auth);
  const [accessCode, setAccessCode] = useState(data.settings.access_code ?? "");
  const [deadline, setDeadline] = useState(
    data.settings.deadline ? data.settings.deadline.slice(0, 16) : ""
  );
  const [responseLimit, setResponseLimit] = useState(
    data.settings.response_limit ? String(data.settings.response_limit) : ""
  );
  const [retentionDays, setRetentionDays] = useState(String(data.settings.retention_days));

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [publicUrl, setPublicUrl] = useState("");
  const [qrUrl, setQrUrl] = useState("");

  useEffect(() => {
    const url = `${window.location.origin}/c/${data.project.slug}`;
    setPublicUrl(url);
    QRCode.toDataURL(url, { width: 180, margin: 1 }).then(setQrUrl).catch(() => {});
  }, [data.project.slug]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/projects/${data.project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          folder_name: folderName.trim() || null,
          collection_mode: collectionMode,
          default_interface: defaultInterface,
          settings: {
            confirmation_message: confirmationMessage,
            consent_required: consentRequired,
            consent_text: consentText,
            ai_disclosure_text: aiDisclosureText,
            allow_anonymous: allowAnonymous,
            require_auth: requireAuth,
            access_code: accessCode.trim() || null,
            deadline: deadline ? new Date(deadline).toISOString() : null,
            response_limit: responseLimit ? Number(responseLimit) : null,
            retention_days: Math.max(7, Number(retentionDays) || 365),
          },
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error ?? "Save failed");
      }
      toast({ title: "Project settings saved", variant: "success" });
      onRefresh();
    } catch (err) {
      toast({
        title: "Failed to save settings",
        description: err instanceof Error ? err.message : "Try again",
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (
      !window.confirm(
        `Permanently delete "${data.project.title}" and all responses, transcripts, insights, and reports?`
      )
    ) {
      return;
    }
    setDeleting(true);
    const res = await fetch(`/api/projects/${data.project.id}`, { method: "DELETE" });
    if (res.ok) {
      toast({ title: "Project deleted", variant: "success" });
      router.push("/forms");
    } else {
      setDeleting(false);
      toast({ title: "Deletion failed", variant: "error" });
    }
  }

  const embedCode = `<iframe src="${publicUrl}/embed" width="100%" height="680" style="border:1px solid #E5E5E5;border-radius:6px;" title="${data.project.title}"></iframe>`;
  const inviteTemplate = `Subject: Invitation to participate — ${data.project.title}\n\nHello,\n\nYou are invited to share your perspective in our study: "${data.project.title}".\n\nParticipate here: ${publicUrl}${accessCode ? `\nAccess code: ${accessCode}` : ""}\n\nThank you for your time.`;

  function copyText(text: string, label: string) {
    navigator.clipboard.writeText(text);
    toast({ title: `${label} copied`, variant: "success" });
  }

  return (
    <form onSubmit={handleSave} className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
      <div className="lg:col-span-7 space-y-5">
        {/* Collection Mode Configuration */}
        <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-4">
          <div>
            <h2 className="text-[15px] font-semibold">Collection Mode</h2>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Change how respondents interact without rebuilding your questions or research dimensions.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {[
              { mode: "form_only" as const, def: "form" as const, label: "Form only", desc: "Conventional structured form." },
              { mode: "conversational_only" as const, def: "conversational" as const, label: "Conversational only", desc: "Adaptive AI research interviewer." },
              { mode: "both" as const, def: "form" as const, label: "Both — Form default", desc: "Respondent chooses; form highlighted." },
              { mode: "both" as const, def: "conversational" as const, label: "Both — Conversation default", desc: "Respondent chooses; AI highlighted." },
            ].map((opt) => {
              const active =
                collectionMode === opt.mode &&
                (opt.mode !== "both" || defaultInterface === opt.def);
              return (
                <button
                  key={`${opt.mode}-${opt.def}`}
                  type="button"
                  onClick={() => {
                    setCollectionMode(opt.mode);
                    setDefaultInterface(opt.def);
                  }}
                  className={cn(
                    "rounded-md border p-3 text-left transition-colors cursor-pointer",
                    active
                      ? "border-[#14B8A6] bg-[#14B8A6]/8"
                      : "border-[var(--border-primary)] hover:bg-[var(--bg-secondary)]"
                  )}
                >
                  <div className="text-[13px] font-medium">{opt.label}</div>
                  <div className="text-[11px] text-[var(--text-secondary)]">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Publication, Access & Limits */}
        <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-4">
          <h2 className="text-[15px] font-semibold">Publication, Access & Limits</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="set-status">Publication status</Label>
              <select
                id="set-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                className="h-9 w-full rounded-md border border-[var(--border-primary)] bg-[var(--bg-primary)] px-2.5 text-[13px]"
              >
                <option value="draft">Draft</option>
                <option value="published">Published</option>
                <option value="closed">Closed</option>
                <option value="archived">Archived</option>
              </select>
            </div>
            <div>
              <Label htmlFor="set-folder">Folder</Label>
              <Input
                id="set-folder"
                value={folderName}
                onChange={(e) => setFolderName(e.target.value)}
                placeholder="e.g. Higher Education"
              />
            </div>
            <div>
              <Label htmlFor="set-deadline">Collection deadline (optional)</Label>
              <Input
                id="set-deadline"
                type="datetime-local"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="set-limit">Maximum response limit (optional)</Label>
              <Input
                id="set-limit"
                type="number"
                min={1}
                value={responseLimit}
                onChange={(e) => setResponseLimit(e.target.value)}
                placeholder="Unlimited"
              />
            </div>
            <div>
              <Label htmlFor="set-code">Access code (optional)</Label>
              <Input
                id="set-code"
                value={accessCode}
                onChange={(e) => setAccessCode(e.target.value)}
                placeholder="Leave blank for open link"
              />
            </div>
            <div>
              <Label htmlFor="set-ret">Data retention policy (days)</Label>
              <Input
                id="set-ret"
                type="number"
                min={7}
                max={3650}
                value={retentionDays}
                onChange={(e) => setRetentionDays(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-2.5 pt-2">
            <div className="flex items-center justify-between rounded border border-[var(--border-primary)] px-3 py-2.5">
              <div>
                <div className="text-[13px] font-medium">Allow anonymous submissions</div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Generates anonymous respondent IDs without collecting names or emails.
                </div>
              </div>
              <Switch
                checked={allowAnonymous}
                onCheckedChange={setAllowAnonymous}
                aria-label="Allow anonymous submissions"
              />
            </div>
            <div className="flex items-center justify-between rounded border border-[var(--border-primary)] px-3 py-2.5">
              <div>
                <div className="text-[13px] font-medium">Require respondent authentication</div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Restrict collection to signed-in CCR Forms accounts.
                </div>
              </div>
              <Switch
                checked={requireAuth}
                onCheckedChange={setRequireAuth}
                aria-label="Require respondent authentication"
              />
            </div>
          </div>
        </section>

        {/* Consent, AI Disclosure & Confirmation */}
        <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#14B8A6]" />
            <h2 className="text-[15px] font-semibold">Privacy, Consent & AI Disclosure</h2>
          </div>

          <div className="flex items-center justify-between rounded border border-[var(--border-primary)] px-3 py-2">
            <span className="text-[13px] font-medium">Require explicit consent checkbox</span>
            <Switch
              checked={consentRequired}
              onCheckedChange={setConsentRequired}
              aria-label="Require explicit consent"
            />
          </div>

          <div>
            <Label htmlFor="set-consent">Consent notice text</Label>
            <Textarea
              id="set-consent"
              value={consentText}
              onChange={(e) => setConsentText(e.target.value)}
              className="min-h-[68px]"
            />
          </div>
          <div>
            <Label htmlFor="set-ai-disc">AI involvement disclosure (shown in conversational mode)</Label>
            <Textarea
              id="set-ai-disc"
              value={aiDisclosureText}
              onChange={(e) => setAiDisclosureText(e.target.value)}
              className="min-h-[68px]"
            />
          </div>
          <div>
            <Label htmlFor="set-confirm">Post-submission confirmation message</Label>
            <Textarea
              id="set-confirm"
              value={confirmationMessage}
              onChange={(e) => setConfirmationMessage(e.target.value)}
              className="min-h-[60px]"
            />
          </div>

          <div className="flex justify-end">
            <Button type="submit" loading={saving}>
              Save Settings
            </Button>
          </div>
        </section>
      </div>

      {/* Right Column: Distribution Tools + Danger Zone */}
      <div className="lg:col-span-5 space-y-4">
        <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-4">
          <h2 className="text-[15px] font-semibold">Share, QR & Embed</h2>

          {qrUrl && (
            <div className="flex items-center gap-4">
              <div className="rounded border border-[var(--border-primary)] bg-white p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qrUrl} alt="QR Code" className="h-28 w-28" />
              </div>
              <div className="space-y-2 text-[12px]">
                <div className="font-medium">Direct QR code</div>
                <p className="text-[var(--text-secondary)]">
                  Scan to open the responsive mobile collection page.
                </p>
                <a href={qrUrl} download={`${data.project.slug}-qr.png`}>
                  <Button variant="outline" size="xs">
                    Download PNG
                  </Button>
                </a>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="mb-0 inline-flex items-center gap-1">
                <Code className="h-3.5 w-3.5" /> Embed iframe snippet
              </Label>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => copyText(embedCode, "Embed snippet")}
              >
                <Copy className="h-3 w-3" /> Copy
              </Button>
            </div>
            <pre className="overflow-x-auto rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-2.5 font-mono text-[11px] text-[var(--text-secondary)]">
              {embedCode}
            </pre>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="mb-0 inline-flex items-center gap-1">
                <Mail className="h-3.5 w-3.5" /> Invitation template
              </Label>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => copyText(inviteTemplate, "Invitation template")}
              >
                <Copy className="h-3 w-3" /> Copy
              </Button>
            </div>
            <pre className="whitespace-pre-wrap rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-2.5 text-[11px] text-[var(--text-secondary)]">
              {inviteTemplate}
            </pre>
          </div>
        </section>

        <section className="rounded-md border border-[#EF4444]/40 bg-[var(--bg-elevated)] p-5 space-y-3">
          <h2 className="text-[14px] font-semibold text-[#EF4444]">Danger Zone</h2>
          <p className="text-[12px] text-[var(--text-secondary)]">
            Deleting this project permanently removes its form structure, responses, transcripts, extracted findings, and reports.
          </p>
          <Button
            variant="danger"
            size="sm"
            onClick={handleDelete}
            loading={deleting}
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete Project
          </Button>
        </section>
      </div>
    </form>
  );
}
