# CCR Forms

**Conversational. Contextual. Research.**  
*Beyond collecting answers. Understanding responses.*

CCR Forms is an AI-powered data collection and research intelligence platform that combines a traditional structured form builder with adaptive AI conversational interviewing, a project-aware Research Assistant, and evidence-linked research synthesis.

---

## Core Architecture & Modules

1. **Workspace & Dashboard** — SQL-derived overview KPIs, response trend visualizations, quick actions, recent projects table, audit activity stream, and clear separation between sample data and real submissions.
2. **Forms & Collection Builder** — 15 question types, multi-section page breaks, cover image upload, drag-and-drop reordering, undo/redo, debounced autosave, conditional branching (`show_question`, `hide_question`, `skip_to_section`), live interactive preview, and configurable collection modes (`form_only`, `conversational_only`, `both` / Respondent Choice).
3. **Conversational Data Collection Engine** — Adaptive AI interviewer grounded in configurable research objectives, dimensions, tone, turn limits, and completion criteria. Maintains a compact evolving session context model with provenance tags (`explicit_report`, `clarified_detail`, `potential_interpretation`, `contradiction`, `uncertainty`), verbatim evidence quotes, dimension coverage tracking, and session recovery.
4. **AI Research Assistant** — Persistent split-pane research collaborator that drafts complete surveys and conversational research frameworks from natural language, critiques existing forms, analyzes project findings, and proposes typed, validated actions (`create_project`, `add_questions`, `update_collection_mode`, `generate_report`) requiring explicit confirmation before execution.
5. **Research Intelligence, Analytics & Reports** — Response explorer with immutable original answers/transcripts, thematic analysis (rename, merge, split, exclude, preserving rare low-frequency themes), descriptive statistics with explicit sample size and missing counts, 4-tier epistemic separation (**Reported Findings**, **Observed Patterns**, **AI Interpretations**, **Unverified Hypotheses**), and editable 13-section synthesis reports with Markdown, CSV dataset, and Print/PDF export.

---

## Technology Stack

- **Frontend:** Next.js 16 (App Router), React 19, TypeScript (strict), Tailwind CSS v4, Lucide Icons, Recharts, TanStack Query
- **Backend:** Next.js Route Handlers, Zod validation, `bcryptjs` password hashing, HTTP-only session cookies
- **Database:**
  - **Production:** Normalized 26-table PostgreSQL schema with UUID primary keys, foreign keys, indexes, and Row Level Security (`supabase/migrations/001_initial_schema.sql`)
  - **Local Prototype Persistence:** Built-in Node.js `node:sqlite` (`DatabaseSync`) storing all 26 normalized relational tables in `data/ccr-forms.db` out of the box with zero external setup
- **AI Service Layer:** Provider-agnostic OpenAI-compatible HTTP client (`src/lib/ai/provider.ts`) with separate Zod-validated services (`InterviewService`, `QuestionGenerationService`, `ResponseExtractionService`, `ThemeAnalysisService`, `InsightGenerationService`, `ResearchAssistantService`, `ReportGenerationService`) plus a clearly labeled Demo Fallback engine when no API key is configured.

---

## Quick Start & Setup

### Prerequisites

- Node.js `>= 22.5` (tested on Node `26.x` with built-in `node:sqlite`)
- npm `>= 10`

### Installation

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

- Click **Open Demo Research Workspace** (or sign in with `researcher@ccrforms.dev` / `demo1234`) to explore pre-seeded sample studies immediately.
- Or click **Create account** to register a fresh workspace and walk through onboarding.
- Visit `/c/student-academic-performance` directly to test the live public respondent experience (Respondent Choice mode).

---

## Environment Variables

Copy `.env.example` to `.env.local`:

```bash
# Provider-agnostic OpenAI-compatible AI configuration (optional; Demo AI Fallback runs when unset)
AI_API_KEY=
AI_BASE_URL=https://api.openai.com/v1
AI_MODEL=gpt-4o-mini
AI_TIMEOUT_MS=25000

# Optional Supabase PostgreSQL configuration for production deployment
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

# Public application URL
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

> **Security note:** `AI_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are strictly server-side and are never bundled into client code.

---

## Database Setup

### Local Development (Automatic)
On first request, `src/lib/db/sqlite.ts` automatically creates `data/ccr-forms.db`, executes all 26 relational table migrations with `PRAGMA foreign_keys = ON`, and seeds clearly tagged sample demo projects (`is_demo = 1`).

### Supabase PostgreSQL (Production)
Apply the normalized SQL migration including Row Level Security policies:

```bash
supabase db push
# Or execute supabase/migrations/001_initial_schema.sql directly in the Supabase SQL Editor
```

Original respondent records (`submission_answers`, `conversation_messages`) are architecturally isolated from AI-generated analytical records (`session_context`, `extracted_findings`, `themes`, `ai_insights`, `reports`) and are never overwritten during processing.

---

## AI Provider Configuration

CCR Forms works with any OpenAI-compatible endpoint (OpenAI, OpenRouter, Azure OpenAI, Together, Groq, Ollama, etc.):

1. Set `AI_API_KEY`, `AI_BASE_URL`, and `AI_MODEL` in `.env.local`.
2. Restart the dev/production server.
3. Verify live status and latency telemetry under **Management → Integrations**.

If `AI_API_KEY` is omitted:
- Traditional forms, conditional logic, publishing, submissions, CSV export, and workspace management remain 100% functional.
- Conversational collection, Research Assistant, Insights synthesis, and Report generation operate in a clearly labeled **Demo Fallback** mode so no workflow is blocked.

---

## Development Commands

```bash
npm run dev      # Start local development server (http://localhost:3000)
npm run build    # Build optimized production bundle
npm run start    # Start production server
npm run lint     # Run ESLint
npx tsc --noEmit # Run strict TypeScript typecheck
```

---

## Deployment

### Cloudflare Workers (Recommended — `vinext` + D1 + R2)

CCR Forms is pre-configured for **Cloudflare Workers** via `vinext` (`vite.config.ts` + `cloudflare.config.ts`) with native **Cloudflare D1** (`ccr-forms-db`) for relational persistence, **Cloudflare R2** (`ccr-forms-uploads`) for file uploads, and Workers Observability (logs & traces enabled).

1. Authenticate the Cloudflare CLI:
   ```bash
   npx cf auth login
   ```
2. Provision the D1 database and R2 bucket (or let Cloudflare provision them):
   ```bash
   npx cf d1 create ccr-forms-db
   npx cf r2 bucket create ccr-forms-uploads
   npx cf d1 migrations apply ccr-forms-db --remote
   ```
   *(Note: The app also idempotently auto-bootstraps the schema on first request if D1 is empty.)*
3. Build and deploy to Cloudflare Workers:
   ```bash
   npm run build:vinext
   npm run deploy:vinext
   ```
4. Set your OpenAI API key securely as an encrypted Worker secret (never commit keys):
   ```bash
   npx wrangler secret put AI_API_KEY --name ccr-forms
   ```
   Or configure `AI_API_KEY` (and optional `AI_BASE_URL` / `AI_MODEL`) in **Cloudflare Dashboard → Workers & Pages → `ccr-forms` → Settings → Variables and Secrets**.
5. For **Cloudflare Workers Builds (GitHub CI/CD)**: connect `the-meyiwa/ccr-forms-app`, set Build command to `npm run build:vinext` and Deploy command to `npm run deploy:vinext`, and bind `DB` (`ccr-forms-db`), `UPLOADS` (`ccr-forms-uploads`), and secret `AI_API_KEY`.

### Local Workers Preview (`workerd` + local D1 & R2)

```bash
npm run dev:vinext    # Vite HMR dev server inside workerd (port 3001)
npm run build:vinext  # Production Cloudflare Workers bundle
npm run start:vinext  # Local Workers preview with simulated D1 & R2
```

### Vercel + Supabase (Alternative)

1. Provision a Supabase project and apply `supabase/migrations/001_initial_schema.sql`.
2. Connect this repository to Vercel.
3. Add `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `NEXT_PUBLIC_APP_URL` in **Vercel Project Settings → Environment Variables**.
4. Deploy. Public collection routes are served at `/c/<project-slug>` and responsive embeds at `/c/<project-slug>/embed`.
