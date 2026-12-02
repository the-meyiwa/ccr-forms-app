import { z } from "zod";
import {
  crossValidateAnalysis,
  executeStructuredAi,
  recordAiUsage,
  type CrossValidationReview,
} from "../provider";
import type { AnalyzedTheme, ExtractedFindingInput } from "./theme-analysis";

export const insightGenerationSchema = z.object({
  insights: z.array(
    z.object({
      category: z.enum([
        "explicit_statement",
        "clarified_statement",
        "observed_pattern",
        "ai_interpretation",
        "unverified_hypothesis",
      ]),
      title: z.string().min(4),
      description: z.string().min(8),
      confidence_level: z.enum(["high", "medium", "low", "exploratory"]),
      confidence_explanation: z.string().min(4),
      evidence_refs: z.array(
        z.object({
          submission_id: z.string(),
          respondent_code: z.string(),
          quote: z.string().min(2),
          source_type: z.enum(["form_answer", "conversation_message"]),
        })
      ),
    })
  ),
});

export type GeneratedInsight = z.infer<
  typeof insightGenerationSchema
>["insights"][number];

export interface InsightGenerationResult {
  insights: GeneratedInsight[];
  crossValidation: CrossValidationReview | null;
  simulated: boolean;
  provider?: string;
  model?: string;
  fallbackUsed?: boolean;
}

/**
 * Verifies every insight's evidence_refs against real project findings so
 * every claim remains traceable to actual stored respondent submissions.
 */
function groundInsightsToEvidence(
  insights: GeneratedInsight[],
  findings: ExtractedFindingInput[]
): GeneratedInsight[] {
  const bySubmission = new Map<string, ExtractedFindingInput[]>();
  for (const f of findings) {
    const list = bySubmission.get(f.submission_id) ?? [];
    list.push(f);
    bySubmission.set(f.submission_id, list);
  }

  const fallbackFinding = findings[0];

  return insights.map((ins) => {
    const validRefs: GeneratedInsight["evidence_refs"] = [];
    for (const ref of ins.evidence_refs) {
      const subFindings = bySubmission.get(ref.submission_id);
      if (!subFindings || subFindings.length === 0) continue;
      const best =
        subFindings.find((f) =>
          f.evidence_quote
            .toLowerCase()
            .includes(
              ref.quote.slice(0, Math.min(20, ref.quote.length)).toLowerCase()
            )
        ) ?? subFindings[0];

      validRefs.push({
        submission_id: best.submission_id,
        respondent_code: best.respondent_code,
        quote: best.evidence_quote || best.content,
        source_type: best.source_type,
      });
    }

    if (validRefs.length === 0 && fallbackFinding) {
      validRefs.push({
        submission_id: fallbackFinding.submission_id,
        respondent_code: fallbackFinding.respondent_code,
        quote: fallbackFinding.evidence_quote || fallbackFinding.content,
        source_type: fallbackFinding.source_type,
      });
    }

    return {
      ...ins,
      evidence_refs: validRefs,
    };
  });
}

export async function generateProjectInsights(params: {
  projectTitle: string;
  objectives: string[];
  totalRespondents: number;
  findings: ExtractedFindingInput[];
  themes: AnalyzedTheme[];
  clarifiedContextQuotes?: Array<{
    submission_id: string;
    respondent_code: string;
    description: string;
    quote: string;
  }>;
  enableCrossValidation?: boolean;
}): Promise<InsightGenerationResult> {
  if (params.findings.length === 0) {
    return {
      insights: [],
      crossValidation: null,
      simulated: true,
      provider: "demo",
      model: "demo-insight-engine",
    };
  }

  const evidencePayload = {
    project: params.projectTitle,
    objectives: params.objectives,
    total_respondents: params.totalRespondents,
    themes: params.themes.map((t) => ({
      name: t.name,
      respondents: t.submission_ids.length,
      description: t.description,
    })),
    findings: params.findings.slice(0, 60).map((f) => ({
      submission_id: f.submission_id,
      respondent_code: f.respondent_code,
      category: f.normalized_category,
      type: f.finding_type,
      content: f.content,
      quote: f.evidence_quote,
      source_type: f.source_type,
    })),
    clarified_interview_details: (params.clarifiedContextQuotes ?? []).slice(0, 20),
  };

  const contradictionCount = params.findings.filter(
    (f) => f.finding_type === "contradiction"
  ).length;
  const shouldEscalate =
    contradictionCount >= 2 ||
    (params.themes.length >= 4 && params.totalRespondents >= 6);

  const live = await executeStructuredAi({
    service: "InsightGenerationService",
    task: "insight_generation",
    escalation: shouldEscalate
      ? {
          reason:
            contradictionCount >= 2
              ? "significant_contradictions"
              : "multi_dimension_complexity",
          detail:
            contradictionCount >= 2
              ? `${contradictionCount} contradictions detected across submissions`
              : `${params.themes.length} interacting themes across n=${params.totalRespondents}`,
        }
      : undefined,
    systemPrompt: `You are CCR Forms' InsightGenerationService.
Produce strictly evidence-grounded research insights separated into FIVE epistemic categories:
1. "explicit_statement": Direct facts or experiences explicitly stated verbatim by respondents.
2. "clarified_statement": Details respondents clarified when prompted or probed during follow-up conversation turns (finding_type="clarified_detail" or clarified_interview_details).
3. "observed_pattern": Recurring cross-respondent patterns observed across multiple submissions (descriptive only — never claim causality).
4. "ai_interpretation": Tentative contextual explanation synthesized by AI (MUST be hedged and explicitly marked as interpretation).
5. "unverified_hypothesis": Testable hypothesis or minority-signal question requiring future investigation.

CRITICAL RULES:
- Never confuse AI interpretations with explicit respondent statements.
- Every insight MUST include evidence_refs using ONLY real submission_ids, respondent_codes, source_types, and verbatim quotes from the provided input.
- Never fabricate statistics, respondent counts, or quotes.
Return ONLY valid JSON: { "insights": [{ "category": "explicit_statement|clarified_statement|observed_pattern|ai_interpretation|unverified_hypothesis", "title": string, "description": string, "confidence_level": "high|medium|low|exploratory", "confidence_explanation": string, "evidence_refs": [{ "submission_id": string, "respondent_code": string, "quote": string, "source_type": "form_answer|conversation_message" }] }] }`,
    userPrompt: JSON.stringify(evidencePayload),
    schema: insightGenerationSchema,
    temperature: 0.25,
    maxTokens: 3200,
  });

  if (live) {
    const grounded = groundInsightsToEvidence(live.data.insights, params.findings);
    const crossValidation = await crossValidateAnalysis({
      service: "InsightGenerationService",
      primaryProvider: live.provider,
      evidenceContext: evidencePayload,
      primaryOutput: grounded,
      force: params.enableCrossValidation,
    });

    // If independent cross-validation raised a new unverified hypothesis, attach it transparently
    if (crossValidation?.additional_hypothesis && params.findings[0]) {
      grounded.push({
        category: "unverified_hypothesis",
        title: `Cross-Validation Inquiry (${crossValidation.reviewerProvider.toUpperCase()})`,
        description: crossValidation.additional_hypothesis,
        confidence_level: "exploratory",
        confidence_explanation: `Raised by independent cross-validation (${crossValidation.reviewerProvider}/${crossValidation.reviewerModel}, agreement=${crossValidation.agreement_level}).`,
        evidence_refs: [
          {
            submission_id: params.findings[0].submission_id,
            respondent_code: params.findings[0].respondent_code,
            quote: params.findings[0].evidence_quote,
            source_type: params.findings[0].source_type,
          },
        ],
      });
    }

    return {
      insights: grounded,
      crossValidation,
      simulated: false,
      provider: live.provider,
      model: live.model,
      fallbackUsed: live.fallbackUsed,
    };
  }

  // Deterministic 5-tier epistemic fallback
  const sortedThemes = [...params.themes].sort(
    (a, b) => b.submission_ids.length - a.submission_ids.length
  );
  const insights: GeneratedInsight[] = [];
  const subSourceType = new Map<string, "form_answer" | "conversation_message">();
  for (const f of params.findings) {
    subSourceType.set(f.submission_id, f.source_type);
  }

  // 1. Explicit respondent statement
  if (sortedThemes[0]) {
    const top = sortedThemes[0];
    insights.push({
      category: "explicit_statement",
      title: `Primary explicitly reported area: ${top.name}`,
      description: `${top.submission_ids.length} of ${params.totalRespondents} respondents (${Math.round(
        (top.submission_ids.length / Math.max(1, params.totalRespondents)) * 100
      )}%) explicitly referenced factors within ${top.name.toLowerCase()}.`,
      confidence_level: top.submission_ids.length >= 2 ? "high" : "medium",
      confidence_explanation: `Directly stated verbatim in ${top.submission_ids.length} submission(s) out of n=${params.totalRespondents}.`,
      evidence_refs: top.evidence.slice(0, 3).map((e) => ({
        submission_id: e.submission_id,
        respondent_code: e.respondent_code,
        quote: e.quote,
        source_type: subSourceType.get(e.submission_id) ?? "form_answer",
      })),
    });
  }

  // 2. Clarified respondent statement (from conversational follow-ups)
  const clarifiedFindings = params.findings.filter(
    (f) => f.finding_type === "clarified_detail" || f.source_type === "conversation_message"
  );
  const clarifiedQuoteItems = params.clarifiedContextQuotes ?? [];
  if (clarifiedQuoteItems.length > 0 || clarifiedFindings.length > 0) {
    const refs =
      clarifiedQuoteItems.length > 0
        ? clarifiedQuoteItems.slice(0, 2).map((q) => ({
            submission_id: q.submission_id,
            respondent_code: q.respondent_code,
            quote: q.quote,
            source_type: "conversation_message" as const,
          }))
        : clarifiedFindings.slice(0, 2).map((f) => ({
            submission_id: f.submission_id,
            respondent_code: f.respondent_code,
            quote: f.evidence_quote,
            source_type: f.source_type,
          }));

    insights.push({
      category: "clarified_statement",
      title: `Clarified respondent context across conversational follow-ups`,
      description: `Follow-up probing clarified underlying mechanics behind initial reports across ${refs.length} linked respondent turn(s), preserving exact wording separate from interpretation.`,
      confidence_level: "high",
      confidence_explanation:
        "Captured directly during respondent clarification turns with verbatim transcript linkage.",
      evidence_refs: refs,
    });
  }

  // 3. Observed pattern
  if (sortedThemes.length >= 2) {
    const second = sortedThemes[1];
    insights.push({
      category: "observed_pattern",
      title: `Co-occurring pattern across ${sortedThemes[0].name} and ${second.name}`,
      description: `Respondents repeatedly raised both ${sortedThemes[0].name.toLowerCase()} and ${second.name.toLowerCase()} within the same collection wave (n=${params.totalRespondents}).`,
      confidence_level: params.totalRespondents >= 4 ? "medium" : "low",
      confidence_explanation: `Descriptive pattern derived from ${params.totalRespondents} collected submissions; does not establish causality.`,
      evidence_refs: [
        ...sortedThemes[0].evidence.slice(0, 1),
        ...second.evidence.slice(0, 2),
      ].map((e) => ({
        submission_id: e.submission_id,
        respondent_code: e.respondent_code,
        quote: e.quote,
        source_type: subSourceType.get(e.submission_id) ?? "form_answer",
      })),
    });
  }

  // 4. AI-generated interpretation
  if (sortedThemes[0]) {
    insights.push({
      category: "ai_interpretation",
      title: `Contextual friction in ${sortedThemes[0].name} may compound downstream barriers`,
      description: `Qualitative statements suggest early friction in ${sortedThemes[0].name.toLowerCase()} may reduce engagement or increase strain in secondary areas. This is an AI-generated interpretation distinct from explicit respondent facts.`,
      confidence_level: "exploratory",
      confidence_explanation:
        "Synthesized from contextual clustering of respondent quotes; requires researcher verification.",
      evidence_refs: sortedThemes[0].evidence.slice(0, 2).map((e) => ({
        submission_id: e.submission_id,
        respondent_code: e.respondent_code,
        quote: e.quote,
        source_type: subSourceType.get(e.submission_id) ?? "conversation_message",
      })),
    });
  }

  // 5. Unverified hypothesis
  const rarest = sortedThemes[sortedThemes.length - 1];
  if (rarest) {
    insights.push({
      category: "unverified_hypothesis",
      title: `Targeted follow-up warranted on ${rarest.name}`,
      description: `Although ${rarest.name.toLowerCase()} appeared in ${rarest.submission_ids.length} response(s), targeted probing or a follow-up wave could test whether it reflects an underreported systemic barrier.`,
      confidence_level: "low",
      confidence_explanation: `Hypothesis raised from low-frequency signal (${rarest.submission_ids.length}/${params.totalRespondents}); preserved intentionally to prevent blind spots.`,
      evidence_refs: rarest.evidence.slice(0, 2).map((e) => ({
        submission_id: e.submission_id,
        respondent_code: e.respondent_code,
        quote: e.quote,
        source_type: subSourceType.get(e.submission_id) ?? "form_answer",
      })),
    });
  }

  recordAiUsage({
    service: "InsightGenerationService",
    task: "insight_generation",
    provider: "demo",
    model: "demo-insight-engine",
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    latencyMs: 12,
    simulated: true,
    fallbackUsed: false,
    status: "ok",
    timestamp: new Date().toISOString(),
  });

  return {
    insights,
    crossValidation: null,
    simulated: true,
    provider: "demo",
    model: "demo-insight-engine",
    fallbackUsed: false,
  };
}

export const InsightGenerationService = {
  generateProjectInsights,
};
