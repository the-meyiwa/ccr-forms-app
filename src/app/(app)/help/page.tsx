import Link from "next/link";
import { MessageSquare, FileText, ShieldCheck, Sparkles, Terminal } from "lucide-react";

export default function HelpPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 space-y-6">
      <div className="border-b border-[var(--border-primary)] pb-4">
        <h1 className="text-[24px] font-semibold tracking-tight">Help & Documentation</h1>
        <p className="text-[13px] text-[var(--text-secondary)]">
          Core principles of CCR Forms: Conversational. Contextual. Research.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-2">
          <FileText className="h-4 w-4" />
          <h2 className="text-[14px] font-semibold">Traditional Forms & Logic</h2>
          <p className="text-[13px] text-[var(--text-secondary)]">
            Build forms with 15 question types, sections, page breaks, file uploads, and conditional branching. Traditional forms remain 100% functional even without AI credentials configured.
          </p>
        </div>
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-2">
          <MessageSquare className="h-4 w-4 text-[#14B8A6]" />
          <h2 className="text-[14px] font-semibold">Conversational Collection</h2>
          <p className="text-[13px] text-[var(--text-secondary)]">
            Configure research objectives and dimensions in Builder → Research & AI Config. The adaptive interviewer asks relevant follow-ups, tracks dimension coverage, and maintains a structured session context.
          </p>
        </div>
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-2">
          <ShieldCheck className="h-4 w-4 text-[#22C55E]" />
          <h2 className="text-[14px] font-semibold">Epistemic Integrity</h2>
          <p className="text-[13px] text-[var(--text-secondary)]">
            Original answers and verbatim interview transcripts are never overwritten. Insights strictly separate Reported Findings, Observed Patterns, AI Interpretations, and Unverified Hypotheses with verbatim evidence quotes.
          </p>
        </div>
        <div className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-2">
          <Sparkles className="h-4 w-4 text-[#14B8A6]" />
          <h2 className="text-[14px] font-semibold">AI Research Assistant</h2>
          <p className="text-[13px] text-[var(--text-secondary)]">
            Use the <Link href="/assistant" className="underline">Research Assistant</Link> to draft entire surveys, review question bias, inspect project findings, or generate 13-section synthesis reports. Every structural change requires explicit confirmation.
          </p>
        </div>
      </div>

      <section className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-elevated)] p-5 space-y-3">
        <div className="flex items-center gap-2 text-[14px] font-semibold">
          <Terminal className="h-4 w-4" /> Configuring Live LLM & Supabase Credentials
        </div>
        <p className="text-[13px] text-[var(--text-secondary)]">
          Add the following environment variables in <code className="font-mono">.env.local</code> (or Vercel Project Settings) and restart the server:
        </p>
        <pre className="overflow-x-auto rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-3 font-mono text-[12px] text-[var(--text-secondary)]">
{`AI_API_KEY=sk-...
AI_BASE_URL=https://api.openai.com/v1
AI_MODEL=gpt-4o-mini

# Optional production PostgreSQL via Supabase:
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...`}
        </pre>
      </section>
    </div>
  );
}
