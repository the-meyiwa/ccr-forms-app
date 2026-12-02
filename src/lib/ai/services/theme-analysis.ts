import { z } from "zod";
import { executeStructuredAi, recordAiUsage } from "../provider";
import type { ResearchDimension } from "@/types/domain";

export interface ExtractedFindingInput {
  id: string;
  submission_id: string;
  respondent_code: string;
  normalized_category: string;
  finding_type: string;
  content: string;
  evidence_quote: string;
  source_type: "form_answer" | "conversation_message";
}

export const themeAnalysisSchema = z.object({
  themes: z.array(
    z.object({
      name: z.string().min(2),
      description: z.string().min(4),
      dimension_id: z.string().nullable().optional(),
      submission_ids: z.array(z.string()).min(1),
      evidence: z.array(
        z.object({
          submission_id: z.string(),
          finding_id: z.string().nullable().optional(),
          respondent_code: z.string(),
          quote: z.string().min(2),
        })
      ),
    })
  ),
});

export type AnalyzedTheme = z.infer<typeof themeAnalysisSchema>["themes"][number];

export interface ThemeAnalysisResult {
  themes: AnalyzedTheme[];
  simulated: boolean;
  provider?: string;
  model?: string;
  fallbackUsed?: boolean;
}

/**
 * Grounds AI-returned theme evidence strictly against real DB findings and submissions
 * so hallucinated submission IDs or fabricated quotes can never be persisted.
 */
function groundThemesToEvidence(
  themes: AnalyzedTheme[],
  findings: ExtractedFindingInput[],
  validDimensionIds: Set<string>
): AnalyzedTheme[] {
  const bySubmission = new Map<string, ExtractedFindingInput[]>();
  const byFindingId = new Map<string, ExtractedFindingInput>();
  for (const f of findings) {
    byFindingId.set(f.id, f);
    const list = bySubmission.get(f.submission_id) ?? [];
    list.push(f);
    bySubmission.set(f.submission_id, list);
  }

  const grounded: AnalyzedTheme[] = [];
  for (const t of themes) {
    const validSubIds = new Set(
      t.submission_ids.filter((id) => bySubmission.has(id))
    );

    const validEvidence: AnalyzedTheme["evidence"] = [];
    for (const ev of t.evidence) {
      const matchedFinding =
        (ev.finding_id && byFindingId.get(ev.finding_id)) ||
        (bySubmission.get(ev.submission_id) ?? []).find((f) =>
          f.evidence_quote
            .toLowerCase()
            .includes(ev.quote.slice(0, Math.min(20, ev.quote.length)).toLowerCase())
        ) ||
        bySubmission.get(ev.submission_id)?.[0];

      if (!matchedFinding) continue;
      validSubIds.add(matchedFinding.submission_id);
      validEvidence.push({
        submission_id: matchedFinding.submission_id,
        finding_id: matchedFinding.id,
        respondent_code: matchedFinding.respondent_code,
        quote: matchedFinding.evidence_quote || matchedFinding.content,
      });
    }

    if (validSubIds.size === 0 || validEvidence.length === 0) continue;

    grounded.push({
      name: t.name,
      description: t.description,
      dimension_id:
        t.dimension_id && validDimensionIds.has(t.dimension_id)
          ? t.dimension_id
          : null,
      submission_ids: Array.from(validSubIds),
      evidence: validEvidence,
    });
  }

  return grounded;
}

export async function analyzeProjectThemes(params: {
  projectTitle: string;
  objectives: string[];
  dimensions: ResearchDimension[];
  totalRespondents: number;
  findings: ExtractedFindingInput[];
}): Promise<ThemeAnalysisResult> {
  if (params.findings.length === 0) {
    return { themes: [], simulated: true, provider: "demo", model: "demo-theme-analyzer" };
  }

  const validDimIds = new Set(params.dimensions.map((d) => d.id));

  const live = await executeStructuredAi({
    service: "ThemeAnalysisService",
    task: "theme_analysis",
    systemPrompt: `You are CCR Forms' ThemeAnalysisService.
Cluster extracted respondent findings into clear, non-overlapping research themes.
Rules:
1. Preserve BOTH recurring themes AND notable rare/low-frequency themes (never discard high-signal minority reports).
2. Every theme evidence item MUST reference ONLY real submission_ids, finding_ids, respondent_codes, and verbatim quotes from the provided findings array.
3. Map dimension_id to a provided dimension id when applicable, otherwise null.
Return ONLY valid JSON: { "themes": [{ "name": string, "description": string, "dimension_id": string | null, "submission_ids": string[], "evidence": [{ "submission_id": string, "finding_id": string | null, "respondent_code": string, "quote": string }] }] }`,
    userPrompt: JSON.stringify({
      project: params.projectTitle,
      objectives: params.objectives,
      dimensions: params.dimensions.map((d) => ({ id: d.id, name: d.name })),
      total_respondents: params.totalRespondents,
      findings: params.findings.slice(0, 70).map((f) => ({
        finding_id: f.id,
        submission_id: f.submission_id,
        respondent_code: f.respondent_code,
        category: f.normalized_category,
        type: f.finding_type,
        content: f.content,
        quote: f.evidence_quote,
      })),
    }),
    schema: themeAnalysisSchema,
    temperature: 0.2,
    maxTokens: 1800,
  });

  if (live) {
    const grounded = groundThemesToEvidence(
      live.data.themes,
      params.findings,
      validDimIds
    );
    if (grounded.length > 0) {
      return {
        themes: grounded,
        simulated: false,
        provider: live.provider,
        model: live.model,
        fallbackUsed: live.fallbackUsed,
      };
    }
  }

  // Deterministic evidence-grounded fallback
  const byCat = new Map<string, ExtractedFindingInput[]>();
  for (const f of params.findings) {
    const cat = f.normalized_category || "General Observation";
    const list = byCat.get(cat) ?? [];
    list.push(f);
    byCat.set(cat, list);
  }

  const themes: AnalyzedTheme[] = Array.from(byCat.entries()).map(([cat, list]) => {
    const uniqueSubIds = Array.from(new Set(list.map((x) => x.submission_id)));
    const dim = params.dimensions.find((d) =>
      d.name.toLowerCase().includes(cat.split(" ")[0].toLowerCase())
    );
    return {
      name: cat,
      description: `Cluster of ${list.length} extracted statement(s) across ${uniqueSubIds.length} respondent(s) related to ${cat.toLowerCase()}.`,
      dimension_id: dim?.id ?? null,
      submission_ids: uniqueSubIds,
      evidence: list.slice(0, 6).map((x) => ({
        submission_id: x.submission_id,
        finding_id: x.id,
        respondent_code: x.respondent_code,
        quote: x.evidence_quote || x.content,
      })),
    };
  });

  recordAiUsage({
    service: "ThemeAnalysisService",
    task: "theme_analysis",
    provider: "demo",
    model: "demo-theme-analyzer",
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    latencyMs: 10,
    simulated: true,
    fallbackUsed: false,
    status: "ok",
    timestamp: new Date().toISOString(),
  });

  return {
    themes,
    simulated: true,
    provider: "demo",
    model: "demo-theme-analyzer",
    fallbackUsed: false,
  };
}

export const ThemeAnalysisService = {
  analyzeProjectThemes,
};
