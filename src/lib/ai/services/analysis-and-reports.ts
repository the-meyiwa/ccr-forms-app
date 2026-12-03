import { getDb, newId, nowIso, logAudit, type SqlParam } from "@/lib/db/sqlite";
import { getFullProject, type FullProjectData } from "@/lib/db/projects";
import { safeJsonParse } from "@/lib/utils";
import { extractFindingsForSubmission } from "./response-extraction";
import {
  analyzeProjectThemes,
  type ExtractedFindingInput,
} from "./theme-analysis";
import { generateProjectInsights } from "./insight-generation";
import { generateResearchReportWithStats } from "./report-generation";

export interface DescriptiveStatBlock {
  questionId: string;
  questionTitle: string;
  questionType: string;
  sampleSize: number;
  missingCount: number;
  numericStats?: {
    mean: number;
    median: number;
    min: number;
    max: number;
  };
  distribution?: Array<{
    label: string;
    count: number;
    percentage: number;
  }>;
}

export async function computeDescriptiveStats(
  projectId: string,
  preloadedFull?: FullProjectData | null
): Promise<{
  totalSubmissions: number;
  formSubmissions: number;
  conversationalSubmissions: number;
  avgDurationSeconds: number | null;
  questionStats: DescriptiveStatBlock[];
}> {
  const db = await getDb();
  const [subs, full, allAnswerRows] = await Promise.all([
    db.queryAll(
      "SELECT id, collection_mode, duration_seconds FROM submissions WHERE project_id = ?",
      projectId
    ),
    preloadedFull !== undefined ? Promise.resolve(preloadedFull) : getFullProject(projectId),
    db.queryAll<{ question_id: string; raw_value: string; parsed_value_json: string | null }>(
      `SELECT sa.question_id, sa.raw_value, sa.parsed_value_json
       FROM submission_answers sa
       JOIN submissions s ON s.id = sa.submission_id
       WHERE s.project_id = ?`,
      projectId
    ),
  ]);

  const totalSubmissions = subs.length;
  const formSubs = subs.filter((s) => s.collection_mode === "form");
  const convSubs = subs.filter((s) => s.collection_mode === "conversational");
  const durations = subs
    .map((s) => Number(s.duration_seconds))
    .filter((n) => !Number.isNaN(n) && n > 0);
  const avgDurationSeconds =
    durations.length > 0
      ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
      : null;

  if (!full || formSubs.length === 0) {
    return {
      totalSubmissions,
      formSubmissions: formSubs.length,
      conversationalSubmissions: convSubs.length,
      avgDurationSeconds,
      questionStats: [],
    };
  }

  // Group all answers in-memory in O(n) instead of N+1 per-question queries
  const answersByQuestion = new Map<
    string,
    Array<{ raw_value: string; parsed_value_json: string | null }>
  >();
  for (const row of allAnswerRows) {
    const qId = String(row.question_id);
    const list = answersByQuestion.get(qId) ?? [];
    list.push(row);
    answersByQuestion.set(qId, list);
  }

  const questionStats: DescriptiveStatBlock[] = [];
  const formSubCount = formSubs.length;

  for (const q of full.questions) {
    if (
      ![
        "single_choice",
        "multiple_choice",
        "dropdown",
        "yes_no",
        "number",
        "rating",
        "linear_scale",
      ].includes(q.type)
    ) {
      continue;
    }

    const rows = answersByQuestion.get(q.id) ?? [];

    const sampleSize = rows.length;
    const missingCount = Math.max(0, formSubCount - sampleSize);

    if (q.type === "number" || q.type === "rating" || q.type === "linear_scale") {
      const nums = rows
        .map((r) => Number(r.raw_value))
        .filter((n) => !Number.isNaN(n))
        .sort((a, b) => a - b);

      if (nums.length === 0) continue;
      const mean = Number(
        (nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2)
      );
      const mid = Math.floor(nums.length / 2);
      const median =
        nums.length % 2 === 0
          ? Number(((nums[mid - 1] + nums[mid]) / 2).toFixed(2))
          : nums[mid];

      const counts = new Map<string, number>();
      for (const n of nums) {
        const key = String(n);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }

      questionStats.push({
        questionId: q.id,
        questionTitle: q.title,
        questionType: q.type,
        sampleSize: nums.length,
        missingCount,
        numericStats: {
          mean,
          median,
          min: nums[0],
          max: nums[nums.length - 1],
        },
        distribution: Array.from(counts.entries()).map(([label, count]) => ({
          label,
          count,
          percentage: Math.round((count / nums.length) * 1000) / 10,
        })),
      });
    } else {
      const counts = new Map<string, number>();
      for (const r of rows) {
        const parsed = safeJsonParse<unknown>(
          String(r.parsed_value_json ?? ""),
          null
        );
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            const label = String(item);
            counts.set(label, (counts.get(label) ?? 0) + 1);
          }
        } else {
          const label = String(r.raw_value);
          counts.set(label, (counts.get(label) ?? 0) + 1);
        }
      }

      const dist = Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([label, count]) => ({
          label,
          count,
          percentage:
            sampleSize > 0 ? Math.round((count / sampleSize) * 1000) / 10 : 0,
        }));

      questionStats.push({
        questionId: q.id,
        questionTitle: q.title,
        questionType: q.type,
        sampleSize,
        missingCount,
        distribution: dist,
      });
    }
  }

  return {
    totalSubmissions,
    formSubmissions: formSubs.length,
    conversationalSubmissions: convSubs.length,
    avgDurationSeconds,
    questionStats,
  };
}

export async function runProjectIntelligencePipeline(params: {
  projectId: string;
  workspaceId: string;
  userId?: string | null;
  enableCrossValidation?: boolean;
}): Promise<{
  processedSubmissions: number;
  themesCount: number;
  insightsCount: number;
  simulated: boolean;
  providersUsed: string[];
  crossValidated: boolean;
}> {
  const db = await getDb();
  const full = await getFullProject(params.projectId, params.workspaceId);
  if (!full) throw new Error("Project not found");

  const submissions = await db.queryAll(
    `SELECT s.*, r.anonymous_code
     FROM submissions s
     JOIN respondents r ON r.id = s.respondent_id
     WHERE s.project_id = ?
     ORDER BY s.submitted_at DESC`,
    params.projectId
  );

  if (submissions.length === 0) {
    return {
      processedSubmissions: 0,
      themesCount: 0,
      insightsCount: 0,
      simulated: true,
      providersUsed: [],
      crossValidated: false,
    };
  }

  const providersUsed = new Set<string>();
  let processedNow = 0;
  for (const sub of submissions) {
    const cntRow = await db.queryOne<{ c: number }>(
      "SELECT COUNT(*) as c FROM extracted_findings WHERE submission_id = ?",
      String(sub.id)
    );
    if (sub.processing_status !== "processed" || Number(cntRow?.c ?? 0) === 0) {
      const ext = await extractFindingsForSubmission(String(sub.id));
      if (ext.provider) providersUsed.add(ext.provider);
      processedNow += 1;
    }
  }

  const findingRows = await db.queryAll(
    `SELECT ef.*, r.anonymous_code
     FROM extracted_findings ef
     JOIN submissions s ON s.id = ef.submission_id
     JOIN respondents r ON r.id = s.respondent_id
     WHERE ef.project_id = ?
     ORDER BY ef.created_at DESC`,
    params.projectId
  );

  const findings: ExtractedFindingInput[] = findingRows.map((f) => ({
    id: String(f.id),
    submission_id: String(f.submission_id),
    respondent_code: String(f.anonymous_code),
    normalized_category: String(f.normalized_category ?? "General Observation"),
    finding_type: String(f.finding_type ?? "fact"),
    content: String(f.content ?? ""),
    evidence_quote: String(f.evidence_quote ?? f.content ?? ""),
    source_type:
      f.source_type === "conversation_message"
        ? "conversation_message"
        : "form_answer",
  }));

  const clarifiedRows = await db.queryAll(
    `SELECT sc.submission_id, sc.description, sc.evidence_quote, r.anonymous_code
     FROM session_context sc
     JOIN collection_sessions cs ON cs.id = sc.session_id
     JOIN respondents r ON r.id = cs.respondent_id
     WHERE cs.project_id = ? AND sc.provenance_type = 'clarified_detail' AND sc.submission_id IS NOT NULL
     ORDER BY sc.created_at DESC
     LIMIT 20`,
    params.projectId
  );

  const totalRespondents = submissions.length;

  // Stage 1: ThemeAnalysisService
  const themeRes = await analyzeProjectThemes({
    projectTitle: full.project.title,
    objectives: full.objectives.map((o) => o.title),
    dimensions: full.dimensions,
    totalRespondents,
    findings,
  });
  if (themeRes.provider) providersUsed.add(themeRes.provider);

  // Stage 2: InsightGenerationService (with 5-tier epistemic separation + optional cross-validation)
  const insightRes = await generateProjectInsights({
    projectTitle: full.project.title,
    objectives: full.objectives.map((o) => o.title),
    totalRespondents,
    findings,
    themes: themeRes.themes,
    clarifiedContextQuotes: clarifiedRows.map((r) => ({
      submission_id: String(r.submission_id),
      respondent_code: String(r.anonymous_code),
      description: String(r.description),
      quote: String(r.evidence_quote),
    })),
    enableCrossValidation: params.enableCrossValidation,
  });
  if (insightRes.provider) providersUsed.add(insightRes.provider);
  if (insightRes.crossValidation) {
    providersUsed.add(insightRes.crossValidation.reviewerProvider);
  }

  const ts = nowIso();
  const stmts: Array<{ sql: string; params: SqlParam[] }> = [
    { sql: "DELETE FROM themes WHERE project_id = ?", params: [params.projectId] },
    { sql: "DELETE FROM ai_insights WHERE project_id = ?", params: [params.projectId] },
  ];

  for (const t of themeRes.themes) {
    const themeId = newId();
    const freq = t.submission_ids.length;
    const pct = Math.round((freq / Math.max(1, totalRespondents)) * 1000) / 10;
    stmts.push({
      sql: `INSERT INTO themes (id, project_id, workspace_id, name, description, dimension_id, is_excluded, frequency_count, respondent_percentage, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
      params: [
        themeId,
        params.projectId,
        params.workspaceId,
        t.name,
        t.description,
        t.dimension_id ?? null,
        freq,
        pct,
        ts,
        ts,
      ],
    });

    for (const ev of t.evidence) {
      stmts.push({
        sql: `INSERT INTO theme_evidence (id, theme_id, submission_id, finding_id, quote, respondent_code, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
        params: [
          newId(),
          themeId,
          ev.submission_id,
          ev.finding_id ?? null,
          ev.quote,
          ev.respondent_code,
          ts,
        ],
      });
    }
  }

  for (const ins of insightRes.insights) {
    stmts.push({
      sql: `INSERT INTO ai_insights (id, project_id, workspace_id, category, title, description, confidence_level, confidence_explanation, evidence_refs_json, is_verified, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      params: [
        newId(),
        params.projectId,
        params.workspaceId,
        ins.category,
        ins.title,
        ins.description,
        ins.confidence_level,
        ins.confidence_explanation,
        JSON.stringify(ins.evidence_refs),
        ts,
      ],
    });
  }

  await db.batch(stmts);

  await logAudit({
    workspaceId: params.workspaceId,
    userId: params.userId,
    action: "insights.processed",
    entityType: "project",
    entityId: params.projectId,
    metadata: {
      title: full.project.title,
      themes: themeRes.themes.length,
      insights: insightRes.insights.length,
      providers: Array.from(providersUsed),
      themeModel: themeRes.model ?? null,
      insightModel: insightRes.model ?? null,
      fallbackUsed: Boolean(themeRes.fallbackUsed || insightRes.fallbackUsed),
      crossValidated: Boolean(insightRes.crossValidation),
    },
  });

  return {
    processedSubmissions: processedNow || submissions.length,
    themesCount: themeRes.themes.length,
    insightsCount: insightRes.insights.length,
    simulated: themeRes.simulated && insightRes.simulated,
    providersUsed: Array.from(providersUsed),
    crossValidated: Boolean(insightRes.crossValidation),
  };
}

export interface DimensionCoverageItem {
  dimensionId: string;
  name: string;
  priority: "required" | "optional" | "exploratory";
  status: "strongly_covered" | "partially_covered" | "underexplored" | "insufficient_evidence";
  respondentCount: number;
  coveragePct: number;
  linkedThemes: number;
  linkedFindings: number;
}

export interface CrossRespondentComparison {
  minimumGroupSize: number;
  modeBreakdown: Array<{
    mode: "form" | "conversational";
    respondents: number;
    avgDurationSeconds: number | null;
    anonymityProtected: boolean;
  }>;
  themeModeComparison: Array<{
    themeId: string;
    themeName: string;
    isEmergent: boolean;
    totalCount: number;
    formCount: number;
    conversationalCount: number;
  }>;
  methodologyNote: string;
}

export async function computeResearchCoverageAndComparison(
  projectId: string,
  preloadedFull?: FullProjectData | null
): Promise<{
  dimensionCoverage: DimensionCoverageItem[];
  emergentThemes: Array<{ id: string; name: string; frequencyCount: number; respondentPercentage: number }>;
  crossRespondent: CrossRespondentComparison;
}> {
  const db = await getDb();
  const [full, subs, themes, themeEvidence, findings, sessions] = await Promise.all([
    preloadedFull !== undefined ? Promise.resolve(preloadedFull) : getFullProject(projectId),
    db.queryAll(
      "SELECT id, collection_mode, duration_seconds FROM submissions WHERE project_id = ?",
      projectId
    ),
    db.queryAll(
      "SELECT id, name, dimension_id, frequency_count, respondent_percentage FROM themes WHERE project_id = ? AND is_excluded = 0 AND merged_into_id IS NULL ORDER BY frequency_count DESC",
      projectId
    ),
    db.queryAll(
      `SELECT te.theme_id, te.submission_id
       FROM theme_evidence te
       JOIN themes t ON t.id = te.theme_id
       WHERE t.project_id = ? AND t.is_excluded = 0 AND t.merged_into_id IS NULL`,
      projectId
    ),
    db.queryAll(
      "SELECT submission_id, dimension_id FROM extracted_findings WHERE project_id = ?",
      projectId
    ),
    db.queryAll(
      "SELECT coverage_json FROM collection_sessions WHERE project_id = ?",
      projectId
    ),
  ]);

  const subModeMap = new Map<string, "form" | "conversational">();
  for (const s of subs) {
    subModeMap.set(
      String(s.id),
      s.collection_mode === "conversational" ? "conversational" : "form"
    );
  }
  const totalSubs = subs.length;

  const dimensionCoverage: DimensionCoverageItem[] = (full?.dimensions ?? []).map((dim) => {
    const dimThemeIds = new Set(
      themes.filter((t) => t.dimension_id === dim.id).map((t) => String(t.id))
    );
    const dimSubIds = new Set<string>();
    for (const te of themeEvidence) {
      if (dimThemeIds.has(String(te.theme_id))) {
        dimSubIds.add(String(te.submission_id));
      }
    }
    let linkedFindings = 0;
    for (const f of findings) {
      if (f.dimension_id === dim.id) {
        linkedFindings += 1;
        dimSubIds.add(String(f.submission_id));
      }
    }
    let convHighMedCount = 0;
    for (const s of sessions) {
      const cov = safeJsonParse<Record<string, string>>(String(s.coverage_json ?? "{}"), {});
      if (cov[dim.id] === "high" || cov[dim.id] === "medium") {
        convHighMedCount += 1;
      }
    }

    const respondentCount = Math.max(dimSubIds.size, convHighMedCount);
    const coveragePct =
      totalSubs > 0 ? Math.min(100, Math.round((respondentCount / totalSubs) * 100)) : 0;

    let status: DimensionCoverageItem["status"] = "insufficient_evidence";
    if (totalSubs === 0 || respondentCount === 0) {
      status = "insufficient_evidence";
    } else if (coveragePct >= 50 && respondentCount >= 2) {
      status = "strongly_covered";
    } else if (coveragePct >= 25 || respondentCount >= 2) {
      status = "partially_covered";
    } else {
      status = "underexplored";
    }

    return {
      dimensionId: dim.id,
      name: dim.name,
      priority: dim.priority,
      status,
      respondentCount,
      coveragePct,
      linkedThemes: dimThemeIds.size,
      linkedFindings,
    };
  });

  const emergentThemes = themes
    .filter((t) => !t.dimension_id)
    .map((t) => ({
      id: String(t.id),
      name: String(t.name),
      frequencyCount: Number(t.frequency_count ?? 0),
      respondentPercentage: Number(t.respondent_percentage ?? 0),
    }));

  const MIN_GROUP_SIZE = 3;
  const modeBreakdown = (["form", "conversational"] as const).map((mode) => {
    const list = subs.filter((s) =>
      mode === "conversational"
        ? s.collection_mode === "conversational"
        : s.collection_mode !== "conversational"
    );
    const durs = list
      .map((s) => Number(s.duration_seconds))
      .filter((n) => !Number.isNaN(n) && n > 0);
    return {
      mode,
      respondents: list.length,
      avgDurationSeconds:
        durs.length > 0 ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null,
      anonymityProtected: list.length > 0 && list.length < MIN_GROUP_SIZE,
    };
  });

  const themeModeComparison = themes.map((t) => {
    const tid = String(t.id);
    const formSubSet = new Set<string>();
    const convSubSet = new Set<string>();
    for (const te of themeEvidence) {
      if (String(te.theme_id) !== tid) continue;
      const subId = String(te.submission_id);
      if (subModeMap.get(subId) === "conversational") convSubSet.add(subId);
      else formSubSet.add(subId);
    }
    return {
      themeId: tid,
      themeName: String(t.name),
      isEmergent: !t.dimension_id,
      totalCount: Number(t.frequency_count ?? 0),
      formCount: formSubSet.size,
      conversationalCount: convSubSet.size,
    };
  });

  return {
    dimensionCoverage,
    emergentThemes,
    crossRespondent: {
      minimumGroupSize: MIN_GROUP_SIZE,
      modeBreakdown,
      themeModeComparison,
      methodologyNote:
        "Descriptive cross-respondent breakdown only. Subgroup counts below n=3 are flagged for anonymity protection, and differences do not imply causation.",
    },
  };
}

export interface SurfacedContradiction {
  id: string;
  respondentCode: string;
  source: "interview_context" | "extracted_finding";
  description: string;
  quote: string;
  createdAt: string;
}

export interface AnalyticalLimitation {
  code: string;
  severity: "info" | "warning";
  title: string;
  detail: string;
}

export async function computeContradictionsAndLimitations(
  projectId: string,
  preloadedFull?: FullProjectData | null
): Promise<{
  contradictions: SurfacedContradiction[];
  analyticalLimitations: AnalyticalLimitation[];
}> {
  const db = await getDb();

  const [full, ctxRows, findingRows, subs] = await Promise.all([
    preloadedFull !== undefined ? Promise.resolve(preloadedFull) : getFullProject(projectId),
    db.queryAll(
      `SELECT sc.id, sc.description, sc.evidence_quote, sc.created_at, r.anonymous_code
       FROM session_context sc
       JOIN collection_sessions cs ON cs.id = sc.session_id
       JOIN respondents r ON r.id = cs.respondent_id
       WHERE cs.project_id = ? AND sc.provenance_type = 'contradiction'
       ORDER BY sc.created_at DESC LIMIT 20`,
      projectId
    ),
    db.queryAll(
      `SELECT ef.id, ef.content, ef.evidence_quote, ef.created_at, r.anonymous_code
       FROM extracted_findings ef
       JOIN submissions s ON s.id = ef.submission_id
       JOIN respondents r ON r.id = s.respondent_id
       WHERE ef.project_id = ? AND ef.finding_type = 'contradiction'
       ORDER BY ef.created_at DESC LIMIT 20`,
      projectId
    ),
    db.queryAll(
      "SELECT id, collection_mode, status, processing_status, duration_seconds FROM submissions WHERE project_id = ?",
      projectId
    ),
  ]);

  const contradictions: SurfacedContradiction[] = [
    ...ctxRows.map((c) => ({
      id: `ctx-${String(c.id)}`,
      respondentCode: String(c.anonymous_code),
      source: "interview_context" as const,
      description: String(c.description),
      quote: String(c.evidence_quote ?? ""),
      createdAt: String(c.created_at),
    })),
    ...findingRows.map((f) => ({
      id: `ef-${String(f.id)}`,
      respondentCode: String(f.anonymous_code),
      source: "extracted_finding" as const,
      description: String(f.content),
      quote: String(f.evidence_quote ?? ""),
      createdAt: String(f.created_at),
    })),
  ];

  const limitations: AnalyticalLimitation[] = [];
  const total = subs.length;
  const formCount = subs.filter((s) => s.collection_mode !== "conversational").length;
  const convCount = subs.filter((s) => s.collection_mode === "conversational").length;
  const pendingCount = subs.filter((s) => s.processing_status === "pending" || s.processing_status === "failed").length;
  const quickCount = subs.filter((s) => s.duration_seconds !== null && Number(s.duration_seconds) > 0 && Number(s.duration_seconds) < 15).length;

  if (total === 0) {
    limitations.push({
      code: "no_data",
      severity: "warning",
      title: "No responses collected yet",
      detail: "Collect respondent submissions before drawing descriptive or thematic conclusions.",
    });
  } else if (total < 10) {
    limitations.push({
      code: "small_sample",
      severity: "warning",
      title: `Small exploratory sample (n = ${total})`,
      detail: "Findings are descriptive and qualitative only; statistical generalizability and inferential significance cannot be claimed.",
    });
  }

  if (total > 0 && (formCount === 0 || convCount === 0)) {
    limitations.push({
      code: "single_mode",
      severity: "info",
      title: "Single collection mode represented",
      detail:
        convCount === 0
          ? "All submissions came from structured forms without conversational follow-up clarification."
          : "All submissions came from conversational interviews without structured quantitative form baselines.",
    });
  }

  if (pendingCount > 0) {
    limitations.push({
      code: "unprocessed_submissions",
      severity: "warning",
      title: `${pendingCount} submission(s) pending or failed AI extraction`,
      detail: "Original raw responses are preserved intact. Re-run Insights processing to include pending records.",
    });
  }

  if (quickCount > 0) {
    limitations.push({
      code: "rapid_responses",
      severity: "info",
      title: `${quickCount} rapid submission(s) under 15 seconds`,
      detail: "Very fast completions may indicate brief or low-detail responses; inspect raw records before weighting.",
    });
  }

  // Lightweight leading-question phrasing check
  const leadingQuestions = (full?.questions ?? []).filter((q) =>
    /\b(don't you agree|wouldn't you say|obviously|clearly|how bad|how great|why do you hate)\b/i.test(
      q.title
    )
  );
  if (leadingQuestions.length > 0) {
    limitations.push({
      code: "leading_phrasing",
      severity: "warning",
      title: `${leadingQuestions.length} question(s) may contain leading phrasing`,
      detail: `Review wording on: "${leadingQuestions[0].title.slice(0, 80)}" to reduce response bias.`,
    });
  }

  limitations.push({
    code: "non_causal",
    severity: "info",
    title: "Correlation does not imply causation",
    detail: "Co-occurring themes and descriptive statistics summarize reported patterns without establishing causal relationships.",
  });

  return { contradictions, analyticalLimitations: limitations };
}

export async function generateResearchReport(params: {
  projectId: string;
  workspaceId: string;
  userId?: string | null;
  selectedSectionKeys?: string[];
}): Promise<{
  reportId: string;
  simulated: boolean;
  provider?: string;
  model?: string;
}> {
  const stats = await computeDescriptiveStats(params.projectId);
  return generateResearchReportWithStats({
    ...params,
    stats,
  });
}
