import bcrypt from "bcryptjs";
import { getDb, newId } from "./sqlite";

export const DEMO_USER_EMAIL = "researcher@ccrforms.dev";
export const DEMO_USER_PASS = "demo1234";

function daysAgo(days: number, hoursOffset = 0): string {
  const d = new Date(Date.now() - days * 86_400_000 - hoursOffset * 3_600_000);
  return d.toISOString();
}

export function ensureSeeded(): void {
  if (globalThis.__ccrDbSeeded) return;
  const db = getDb();

  const existing = db
    .prepare("SELECT id FROM users WHERE email = ?")
    .get(DEMO_USER_EMAIL) as { id: string } | undefined;
  if (existing) {
    globalThis.__ccrDbSeeded = true;
    return;
  }

  const hash = bcrypt.hashSync(DEMO_USER_PASS, 10);
  const userId = newId();
  const collaboratorId = newId();
  const workspaceId = newId();
  const created = daysAgo(14);

  db.prepare(
    `INSERT INTO users (id, email, password_hash, name, intended_use, onboarding_completed, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(
    userId,
    DEMO_USER_EMAIL,
    hash,
    "Dr. Elena Vance",
    "Academic & institutional mixed-methods research",
    created,
    created
  );

  db.prepare(
    `INSERT INTO users (id, email, password_hash, name, intended_use, onboarding_completed, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(
    collaboratorId,
    "analyst@ccrforms.dev",
    hash,
    "Marcus Chen",
    "Qualitative coding & survey analysis",
    daysAgo(12),
    daysAgo(12)
  );

  db.prepare(
    `INSERT INTO workspaces (id, name, slug, owner_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(workspaceId, "Northbridge Research Lab", "northbridge-lab", userId, created, created);

  db.prepare(
    `INSERT INTO workspace_members (id, workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)`
  ).run(newId(), workspaceId, userId, "owner", created);

  db.prepare(
    `INSERT INTO workspace_members (id, workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)`
  ).run(newId(), workspaceId, collaboratorId, "researcher", daysAgo(12));

  // =========================================================================
  // DEMO PROJECT 1: Flagship Mixed-Mode Study (Respondent Choice: Form + AI)
  // =========================================================================
  const p1Id = newId();
  const f1Id = newId();
  const s1Id = newId();
  const s2Id = newId();

  db.prepare(
    `INSERT INTO projects (
      id, workspace_id, created_by, title, description, slug, folder_name, status,
      collection_mode, default_interface, is_demo, published_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'published', 'both', 'conversational', 1, ?, ?, ?)`
  ).run(
    p1Id,
    workspaceId,
    userId,
    "University Student Academic Performance Study",
    "Investigating institutional, instructional, and behavioural factors behind undergraduate academic struggles across STEM and Humanities cohorts.",
    "student-academic-performance",
    "Higher Education",
    daysAgo(10),
    daysAgo(12),
    daysAgo(1)
  );

  db.prepare(
    `INSERT INTO project_settings (
      id, project_id, confirmation_message, consent_required, consent_text,
      ai_disclosure_text, allow_anonymous, require_auth, retention_days,
      target_respondent_group, conversation_tone, max_turns, completion_criteria, updated_at
    ) VALUES (?, ?, ?, 1, ?, ?, 1, 0, 365, ?, 'warm_empathetic', 8, ?, ?)`
  ).run(
    newId(),
    p1Id,
    "Thank you for sharing your academic experiences. Your response has been recorded anonymously to help improve university teaching and support services.",
    "I consent to participate in this anonymized academic research study. I understand that responses may be analyzed using AI-assisted thematic tools and that I may withdraw before submission.",
    "You are conversing with CCR Forms' AI Research Interviewer. Questions adapt to your answers in real time. Your full transcript is preserved verbatim and reviewed separately from any AI summaries.",
    "Undergraduate university students (Years 1–4) enrolled full-time or part-time",
    "Explore at least Study Habits, Teaching Quality, and Personal/Resource Constraints or conclude gracefully at 8 turns.",
    daysAgo(10)
  );

  const obj1Id = newId();
  const obj2Id = newId();
  db.prepare(
    `INSERT INTO research_objectives (id, project_id, title, description, order_index, created_at) VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    obj1Id,
    p1Id,
    "Identify primary instructional and self-regulation barriers to academic performance",
    "Distinguish between lecture comprehension barriers, study habit patterns, and resource or financial pressures.",
    0,
    daysAgo(12)
  );
  db.prepare(
    `INSERT INTO research_objectives (id, project_id, title, description, order_index, created_at) VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    obj2Id,
    p1Id,
    "Evaluate effectiveness of existing university academic support",
    "Determine whether office hours, tutoring, and course materials meet student needs.",
    1,
    daysAgo(12)
  );

  const dimStudy = newId();
  const dimTeaching = newId();
  const dimAttendance = newId();
  const dimResources = newId();
  const dimFinancial = newId();

  const dimensions = [
    [dimStudy, "Study Habits & Time Management", "Routine study schedules, exam preparation, and task initiation patterns.", "required", ["How do you typically prepare for exams?", "What makes starting study sessions harder or easier?"], 0],
    [dimTeaching, "Teaching Quality & Lecture Comprehension", "Clarity of explanations, pacing of lectures, and alignment with assessments.", "required", ["Which aspects of lectures are hardest to follow?", "How aligned are lectures with exam questions?"], 1],
    [dimAttendance, "Lecture Attendance & Engagement", "Frequency of attendance and reasons for missing classes.", "optional", ["How often do you attend lectures in person?", "What factors cause you to miss a class?"], 2],
    [dimResources, "Learning Resources & Support", "Access to textbooks, study spaces, tutoring, and office hours.", "optional", ["Which university learning resources do you actually use?"], 3],
    [dimFinancial, "External Pressures & Financial Constraints", "Part-time work, commuting, family duties, or financial stress impacting coursework.", "exploratory", ["Do outside responsibilities compete with your study hours?"], 4],
  ] as const;

  for (const [id, name, desc, prio, prompts, idx] of dimensions) {
    db.prepare(
      `INSERT INTO research_dimensions (id, project_id, name, description, priority, exploration_prompts_json, order_index, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, p1Id, name, desc, prio, JSON.stringify(prompts), idx, daysAgo(12));
  }

  // Form + Sections + Questions + Conditional Rule
  db.prepare(
    `INSERT INTO forms (id, project_id, title, description, version, updated_at) VALUES (?, ?, ?, ?, 3, ?)`
  ).run(
    f1Id,
    p1Id,
    "University Student Academic Performance Study",
    "Please share your candid experience with lectures, study habits, and institutional support. Estimated time: 4 minutes.",
    daysAgo(10)
  );

  db.prepare(
    `INSERT INTO form_sections (id, form_id, title, description, order_index, has_page_break) VALUES (?, ?, ?, ?, 0, 0)`
  ).run(s1Id, f1Id, "Academic Background & Experience", "Basic context about your coursework and current satisfaction.");

  db.prepare(
    `INSERT INTO form_sections (id, form_id, title, description, order_index, has_page_break) VALUES (?, ?, ?, ?, 1, 1)`
  ).run(s2Id, f1Id, "Instruction, Study Habits & Support", "Deeper questions on learning barriers and university support.");

  const qYear = newId();
  const qSatisfaction = newId();
  const qBarrier = newId();
  const qAttend = newId();
  const qMissFollowup = newId();
  const qStudyHours = newId();
  const qOpenDetail = newId();

  const insertQ = db.prepare(
    `INSERT INTO questions (id, form_id, section_id, type, title, description, placeholder, required, order_index, validation_json, dimension_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertOpt = db.prepare(
    `INSERT INTO question_options (id, question_id, label, value, order_index) VALUES (?, ?, ?, ?, ?)`
  );

  insertQ.run(qYear, f1Id, s1Id, "dropdown", "Current Year of Study", "", "Select your year", 1, 0, "{}", null);
  ["Year 1", "Year 2", "Year 3", "Year 4+"].forEach((opt, i) =>
    insertOpt.run(newId(), qYear, opt, opt, i)
  );

  insertQ.run(
    qSatisfaction,
    f1Id,
    s1Id,
    "linear_scale",
    "How confident do you feel keeping up with your current coursework?",
    "1 = Very overwhelmed, 5 = Completely in control",
    "",
    1,
    1,
    JSON.stringify({ scaleMin: 1, scaleMax: 5, scaleMinLabel: "Overwhelmed", scaleMaxLabel: "In control" }),
    dimStudy
  );

  insertQ.run(
    qBarrier,
    f1Id,
    s2Id,
    "single_choice",
    "What is the single biggest barrier to your academic performance this term?",
    "",
    "",
    1,
    0,
    "{}",
    dimTeaching
  );
  [
    "Lecture pacing or unclear explanations",
    "Procrastination and inconsistent study routines",
    "Balancing part-time work or family duties",
    "Lack of alignment between lectures and exams",
    "Limited access to textbooks or quiet study spaces",
  ].forEach((opt, i) => insertOpt.run(newId(), qBarrier, opt, opt, i));

  insertQ.run(
    qAttend,
    f1Id,
    s2Id,
    "yes_no",
    "Have you skipped more than three lectures this semester?",
    "Used to show a brief follow-up on attendance barriers.",
    "",
    1,
    1,
    "{}",
    dimAttendance
  );

  insertQ.run(
    qMissFollowup,
    f1Id,
    s2Id,
    "long_text",
    "What mainly led you to miss those lectures?",
    "Shown only if you answered Yes above.",
    "e.g. schedule conflict with part-time shift, lecture recordings felt faster...",
    0,
    2,
    "{}",
    dimAttendance
  );

  insertQ.run(
    qStudyHours,
    f1Id,
    s2Id,
    "number",
    "Average weekly hours spent studying outside class",
    "Enter an approximate number between 0 and 80.",
    "e.g. 12",
    1,
    3,
    JSON.stringify({ min: 0, max: 80 }),
    dimStudy
  );

  insertQ.run(
    qOpenDetail,
    f1Id,
    s2Id,
    "long_text",
    "Describe a recent moment where you felt stuck in a course and what helped (or didn't help).",
    "Concrete examples help researchers separate teaching issues from study habits.",
    "Share as much detail as you feel comfortable with...",
    0,
    4,
    "{}",
    dimResources
  );

  // Conditional rule: show qMissFollowup only if qAttend == "Yes"
  db.prepare(
    `INSERT INTO conditional_rules (id, form_id, source_question_id, operator, value, action, target_id)
     VALUES (?, ?, ?, 'equals', 'Yes', 'show_question', ?)`
  ).run(newId(), f1Id, qAttend, qMissFollowup);

  // --- Seed 6 Realistic Submissions (3 Form + 3 Conversational) ---
  const respondentSpecs = [
    { code: "RESP-1041", mode: "form" as const, days: 8, dur: 245, year: "Year 2", conf: "2", barrier: "Lecture pacing or unclear explanations", skipped: "Yes", missReason: "Lectures move through derivations too fast without pausing, so I stopped going and tried to rewatch at 0.75x speed.", hours: "10", open: "In Linear Algebra, the slides skip intermediate algebra steps. Office hours are always packed with 20 students." },
    { code: "RESP-1042", mode: "form" as const, days: 6, dur: 198, year: "Year 3", conf: "3", barrier: "Procrastination and inconsistent study routines", skipped: "No", missReason: "", hours: "8", open: "I understand material when I finally sit down, but without weekly low-stakes quizzes I delay studying until 4 days before midterms." },
    { code: "RESP-1043", mode: "form" as const, days: 4, dur: 312, year: "Year 2", conf: "2", barrier: "Balancing part-time work or family duties", skipped: "Yes", missReason: "I work 22 hours a week in retail to cover rent, and evening shifts leave me exhausted for 8am lectures.", hours: "7", open: "When assignments cluster in week 8, I have to choose between picking up shifts and finishing problem sets." },
  ];

  const subIds: string[] = [];
  const respIds: string[] = [];

  for (const r of respondentSpecs) {
    const rId = newId();
    const subId = newId();
    const ts = daysAgo(r.days);
    respIds.push(rId);
    subIds.push(subId);

    db.prepare(
      `INSERT INTO respondents (id, workspace_id, anonymous_code, is_anonymous, demographics_json, consent_given, consent_timestamp, created_at)
       VALUES (?, ?, ?, 1, ?, 1, ?, ?)`
    ).run(rId, workspaceId, r.code, JSON.stringify({ year: r.year }), ts, ts);

    db.prepare(
      `INSERT INTO submissions (id, project_id, workspace_id, respondent_id, collection_mode, status, processing_status, duration_seconds, summary, categories_json, is_demo, submitted_at)
       VALUES (?, ?, ?, ?, 'form', 'completed', 'processed', ?, ?, ?, 1, ?)`
    ).run(
      subId,
      p1Id,
      workspaceId,
      rId,
      r.dur,
      `${r.year} student reporting "${r.barrier}" with ${r.hours}h/week self-study and confidence ${r.conf}/5.`,
      JSON.stringify([r.barrier.split(" ")[0], r.year]),
      ts
    );

    const insA = db.prepare(
      `INSERT INTO submission_answers (id, submission_id, question_id, raw_value, parsed_value_json, created_at) VALUES (?, ?, ?, ?, ?, ?)`
    );
    insA.run(newId(), subId, qYear, r.year, JSON.stringify(r.year), ts);
    insA.run(newId(), subId, qSatisfaction, r.conf, JSON.stringify(Number(r.conf)), ts);
    insA.run(newId(), subId, qBarrier, r.barrier, JSON.stringify(r.barrier), ts);
    insA.run(newId(), subId, qAttend, r.skipped, JSON.stringify(r.skipped), ts);
    if (r.missReason) {
      insA.run(newId(), subId, qMissFollowup, r.missReason, JSON.stringify(r.missReason), ts);
    }
    insA.run(newId(), subId, qStudyHours, r.hours, JSON.stringify(Number(r.hours)), ts);
    insA.run(newId(), subId, qOpenDetail, r.open, JSON.stringify(r.open), ts);
  }

  // Conversational Submissions (3 rich adaptive interviews with full transcripts & session_context)
  const convSpecs = [
    {
      code: "RESP-2011",
      days: 5,
      dur: 340,
      summary: "Student understands topics during self-study but experiences deadline-driven procrastination coupled with fast lecture pacing.",
      categories: ["Study Habits", "Lecture Pacing"],
      coverage: { [dimStudy]: "high", [dimTeaching]: "high", [dimAttendance]: "medium", [dimResources]: "low", [dimFinancial]: "not_explored" },
      messages: [
        { role: "assistant", dim: dimTeaching, clar: 0, text: "Hello — I'm the CCR Forms AI research interviewer. Thank you for joining this anonymous study on student academic performance. To start, what has felt most challenging about keeping up with your courses this term?" },
        { role: "respondent", dim: dimTeaching, clar: 0, text: "Honestly, I think my biggest problem is that I don't understand what my lecturers teach during live class, so I zone out." },
        { role: "assistant", dim: dimTeaching, clar: 1, text: "Thank you for sharing that. When you feel lost in lectures, is it mostly the pace of the delivery, the way abstract concepts are explained, or gaps in prerequisite material?" },
        { role: "respondent", dim: dimTeaching, clar: 0, text: "Mostly the pace and skipping worked examples. They flash dense proofs on slides and move on before I can even copy the notation." },
        { role: "assistant", dim: dimStudy, clar: 0, text: "That makes sense. Outside of lectures, how do you usually catch up or structure your weekly study time?" },
        { role: "respondent", dim: dimStudy, clar: 0, text: "I usually understand things when I study on my own, but I rarely feel like studying until exams are close." },
        { role: "assistant", dim: dimStudy, clar: 1, text: "You mentioned understanding the work when studying independently, yet waiting until exams approach. Would you say that's mainly because getting started feels overwhelming, competing commitments take over, or exams provide the urgency you need?" },
        { role: "respondent", dim: dimStudy, clar: 0, text: "A mix of feeling overwhelmed by the backlog from fast lectures and only feeling real urgency a week before an exam." },
        { role: "assistant", dim: null, clar: 0, text: "That distinction is really valuable — thank you. We have covered all core study areas clearly. I appreciate your openness, and your anonymous transcript is now saved." },
      ],
      contexts: [
        { cat: "challenge", desc: "Loses comprehension during live lectures due to rapid pacing and skipped worked examples.", quote: "They flash dense proofs on slides and move on before I can even copy the notation.", prov: "explicit_report", conf: "high", dim: dimTeaching },
        { cat: "behavioural_pattern", desc: "Defers independent study until shortly before examinations despite comprehending material when studying.", quote: "I usually understand things when I study on my own, but I rarely feel like studying until exams are close.", prov: "explicit_report", conf: "high", dim: dimStudy },
        { cat: "clarified_detail", desc: "Clarified that study delay is driven by backlog overwhelm from fast lectures plus exam-proximity urgency.", quote: "A mix of feeling overwhelmed by the backlog from fast lectures and only feeling real urgency a week before an exam.", prov: "clarified_detail", conf: "high", dim: dimStudy },
        { cat: "potential_interpretation", desc: "Lecture comprehension backlog may trigger avoidance that reinforces deadline-driven cramming cycles.", quote: "overwhelmed by the backlog from fast lectures", prov: "potential_interpretation", conf: "exploratory", dim: dimStudy },
      ],
    },
    {
      code: "RESP-2012",
      days: 3,
      dur: 285,
      summary: "Commuter student working 18h/week; misses office hours scheduled midday and finds exam questions harder than lecture examples.",
      categories: ["Financial Constraints", "Assessment Alignment", "Resources"],
      coverage: { [dimStudy]: "medium", [dimTeaching]: "high", [dimAttendance]: "medium", [dimResources]: "high", [dimFinancial]: "high" },
      messages: [
        { role: "assistant", dim: dimTeaching, clar: 0, text: "Welcome! I'm the CCR Forms AI interviewer. I'd like to understand your experience with university coursework this semester. What has had the biggest impact on your grades recently?" },
        { role: "respondent", dim: dimTeaching, clar: 0, text: "The exams feel completely different from what we cover in lectures. Class examples are simple, then the midterm asks multi-step synthesis problems we never practiced." },
        { role: "assistant", dim: dimResources, clar: 0, text: "That gap between class examples and exam difficulty sounds frustrating. Have you been able to use office hours, TAs, or past papers to bridge that gap?" },
        { role: "respondent", dim: dimResources, clar: 0, text: "Office hours are always between 1pm and 3pm when I'm commuting or working my part-time library job. And there are almost no annotated solutions for past exams." },
        { role: "assistant", dim: dimFinancial, clar: 1, text: "You mentioned commuting and part-time work limiting access to office hours. Roughly how many hours a week do work and commuting take, and how does that affect your study routine?" },
        { role: "respondent", dim: dimFinancial, clar: 0, text: "About 18 hours of work plus 10 hours on transit. I try to read on the bus, so I actually stay consistent, I just can't attend extra in-person help sessions." },
        { role: "assistant", dim: null, clar: 0, text: "Thank you for walking through both the assessment alignment issue and scheduling barriers for working commuters. Your responses are safely stored and complete our session." },
      ],
      contexts: [
        { cat: "challenge", desc: "Reports mismatch between basic lecture examples and multi-step synthesis questions on exams.", quote: "Class examples are simple, then the midterm asks multi-step synthesis problems we never practiced.", prov: "explicit_report", conf: "high", dim: dimTeaching },
        { cat: "circumstance", desc: "Spends ~28 hours/week combined on part-time employment (18h) and transit (10h), blocking daytime office hours.", quote: "About 18 hours of work plus 10 hours on transit... I just can't attend extra in-person help sessions.", prov: "clarified_detail", conf: "high", dim: dimFinancial },
        { cat: "challenge", desc: "Lack of annotated solutions for past examination papers reduces independent exam preparation efficacy.", quote: "there are almost no annotated solutions for past exams.", prov: "explicit_report", conf: "high", dim: dimResources },
      ],
    },
    {
      code: "RESP-2013",
      days: 1,
      dur: 260,
      summary: "First-year student struggling with transition to unstructured university study and crowded library spaces; values peer study groups.",
      categories: ["Study Habits", "Learning Resources"],
      coverage: { [dimStudy]: "high", [dimTeaching]: "medium", [dimAttendance]: "high", [dimResources]: "high", [dimFinancial]: "not_explored" },
      messages: [
        { role: "assistant", dim: dimStudy, clar: 0, text: "Hi, I'm the CCR Forms AI interviewer conducting an anonymous study on student academic performance. How has managing your coursework been going so far?" },
        { role: "respondent", dim: dimStudy, clar: 0, text: "I attend almost every lecture, yet my midterm grades were much lower than high school. I think I just reread my notes passively without testing myself." },
        { role: "assistant", dim: dimResources, clar: 1, text: "That's a very clear observation about passive rereading. Have any university resources, study workshops, or peer groups helped you adjust how you study?" },
        { role: "respondent", dim: dimResources, clar: 0, text: "Joining an informal study group in week 7 helped way more than anything else. The main library is too noisy and packed before exams, so we book empty classrooms." },
        { role: "assistant", dim: dimTeaching, clar: 0, text: "Peer groups making a difference is notable. Did you receive any structured guidance from lecturers on how to study effectively for university-level exams?" },
        { role: "respondent", dim: dimTeaching, clar: 0, text: "Not really — only one lecturer posted a practice rubric. Most assume first-years already know how to synthesize three chapters into an essay." },
        { role: "assistant", dim: null, clar: 0, text: "Thank you for sharing these concrete experiences about study strategies, library crowding, and first-year expectations. We have everything needed — thank you for participating!" },
      ],
      contexts: [
        { cat: "behavioural_pattern", desc: "High lecture attendance paired with passive note rereading rather than active recall.", quote: "I attend almost every lecture... I think I just reread my notes passively without testing myself.", prov: "explicit_report", conf: "high", dim: dimStudy },
        { cat: "reported_experience", desc: "Informal peer study groups significantly improved comprehension compared to solo study.", quote: "Joining an informal study group in week 7 helped way more than anything else.", prov: "explicit_report", conf: "high", dim: dimResources },
        { cat: "challenge", desc: "Library overcrowding during peak exam periods forces students to seek alternative rooms.", quote: "The main library is too noisy and packed before exams", prov: "explicit_report", conf: "high", dim: dimResources },
      ],
    },
  ];

  for (const c of convSpecs) {
    const rId = newId();
    const sessId = newId();
    const subId = newId();
    const ts = daysAgo(c.days);
    respIds.push(rId);
    subIds.push(subId);

    db.prepare(
      `INSERT INTO respondents (id, workspace_id, anonymous_code, is_anonymous, demographics_json, consent_given, consent_timestamp, created_at)
       VALUES (?, ?, ?, 1, '{}', 1, ?, ?)`
    ).run(rId, workspaceId, c.code, ts, ts);

    db.prepare(
      `INSERT INTO collection_sessions (id, project_id, workspace_id, respondent_id, session_token, mode, status, turn_count, coverage_json, started_at, last_active_at, completed_at)
       VALUES (?, ?, ?, ?, ?, 'conversational', 'completed', ?, ?, ?, ?, ?)`
    ).run(
      sessId,
      p1Id,
      workspaceId,
      rId,
      `demo-tok-${c.code.toLowerCase()}`,
      c.messages.filter((m) => m.role === "respondent").length,
      JSON.stringify(c.coverage),
      ts,
      ts,
      ts
    );

    db.prepare(
      `INSERT INTO submissions (id, project_id, workspace_id, respondent_id, session_id, collection_mode, status, processing_status, duration_seconds, summary, categories_json, is_demo, submitted_at)
       VALUES (?, ?, ?, ?, ?, 'conversational', 'completed', 'processed', ?, ?, ?, 1, ?)`
    ).run(
      subId,
      p1Id,
      workspaceId,
      rId,
      sessId,
      c.dur,
      c.summary,
      JSON.stringify(c.categories),
      ts
    );

    let lastRespMsgId: string | null = null;
    c.messages.forEach((m, idx) => {
      const mId = newId();
      const mTs = new Date(new Date(ts).getTime() + idx * 35_000).toISOString();
      if (m.role === "respondent") lastRespMsgId = mId;
      db.prepare(
        `INSERT INTO conversation_messages (id, session_id, submission_id, role, content, dimension_id, is_clarification, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(mId, sessId, subId, m.role, m.text, m.dim, m.clar, mTs);
    });

    for (const ctx of c.contexts) {
      db.prepare(
        `INSERT INTO session_context (id, session_id, submission_id, category, description, evidence_message_id, evidence_quote, provenance_type, confidence, dimension_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        newId(),
        sessId,
        subId,
        ctx.cat,
        ctx.desc,
        lastRespMsgId,
        ctx.quote,
        ctx.prov,
        ctx.conf,
        ctx.dim,
        ts
      );
    }
  }

  // Seed Extracted Findings, Themes, Theme Evidence, AI Insights (4 Epistemic Categories), and 1 Full Report for Project 1
  const t1Id = newId();
  const t2Id = newId();
  const t3Id = newId();
  const t4Id = newId();

  const themesData = [
    [t1Id, "Fast Lecture Pacing & Missing Worked Examples", "Students report lectures progress rapidly through derivations without worked intermediate steps or alignment with multi-step exam problems.", dimTeaching, 3, 50],
    [t2Id, "Deadline-Driven & Passive Study Habits", "Students delay active studying until exam proximity or rely on passive note rereading without structured checkpoints.", dimStudy, 3, 50],
    [t3Id, "Work & Commute Conflicts With Support Hours", "Part-time employment and transit schedules prevent attendance at morning lectures and midday office hours.", dimFinancial, 2, 33.3],
    [t4Id, "Overcrowded Study Spaces & Support Bottlenecks", "Packed office hours and noisy libraries during peak exam periods push students toward informal peer groups.", dimResources, 2, 33.3],
  ] as const;

  for (const [id, name, desc, dimId, freq, pct] of themesData) {
    db.prepare(
      `INSERT INTO themes (id, project_id, workspace_id, name, description, dimension_id, is_excluded, frequency_count, respondent_percentage, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
    ).run(id, p1Id, workspaceId, name, desc, dimId, freq, pct, daysAgo(1), daysAgo(1));
  }

  const evidenceSeed = [
    [t1Id, subIds[0], "RESP-1041", "Lectures move through derivations too fast without pausing, so I stopped going and tried to rewatch at 0.75x speed."],
    [t1Id, subIds[3], "RESP-2011", "They flash dense proofs on slides and move on before I can even copy the notation."],
    [t1Id, subIds[4], "RESP-2012", "Class examples are simple, then the midterm asks multi-step synthesis problems we never practiced."],
    [t2Id, subIds[1], "RESP-1042", "Without weekly low-stakes quizzes I delay studying until 4 days before midterms."],
    [t2Id, subIds[3], "RESP-2011", "I usually understand things when I study on my own, but I rarely feel like studying until exams are close."],
    [t2Id, subIds[5], "RESP-2013", "I attend almost every lecture... I think I just reread my notes passively without testing myself."],
    [t3Id, subIds[2], "RESP-1043", "I work 22 hours a week in retail to cover rent, and evening shifts leave me exhausted for 8am lectures."],
    [t3Id, subIds[4], "RESP-2012", "Office hours are always between 1pm and 3pm when I'm commuting or working my part-time library job."],
    [t4Id, subIds[0], "RESP-1041", "Office hours are always packed with 20 students."],
    [t4Id, subIds[5], "RESP-2013", "The main library is too noisy and packed before exams, so we book empty classrooms."],
  ] as const;

  for (const [themeId, subId, code, quote] of evidenceSeed) {
    const fId = newId();
    db.prepare(
      `INSERT INTO extracted_findings (id, submission_id, project_id, workspace_id, finding_type, content, normalized_category, evidence_quote, source_type, confidence, created_at)
       VALUES (?, ?, ?, ?, 'challenge', ?, 'Academic Barrier', ?, ?, 'high', ?)`
    ).run(
      fId,
      subId,
      p1Id,
      workspaceId,
      quote,
      quote,
      code.startsWith("RESP-2") ? "conversation_message" : "form_answer",
      daysAgo(1)
    );
    db.prepare(
      `INSERT INTO theme_evidence (id, theme_id, submission_id, finding_id, quote, respondent_code, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(newId(), themeId, subId, fId, quote, code, daysAgo(1));
  }

  const insightsSeed = [
    {
      cat: "reported_finding",
      title: "Rapid lecture pacing without worked intermediate steps impedes live comprehension",
      desc: "Half of respondents (3 of 6) explicitly reported losing track during live lectures when slides skip intermediate algebraic steps or move faster than note-taking.",
      conf: "high",
      expl: "Directly stated verbatim by 3 independent respondents across both traditional form and conversational modes (n=6).",
      verified: 1,
      refs: [
        { submission_id: subIds[0], respondent_code: "RESP-1041", quote: "Lectures move through derivations too fast without pausing", source_type: "form_answer" },
        { submission_id: subIds[3], respondent_code: "RESP-2011", quote: "They flash dense proofs on slides and move on before I can even copy the notation.", source_type: "conversation_message" },
      ],
    },
    {
      cat: "observed_pattern",
      title: "Students working 18–22 hrs/week face compounding schedule exclusion from support",
      desc: "Both respondents reporting substantial part-time employment also reported missing either early lectures or midday office hours, despite remaining motivated to study.",
      conf: "medium",
      expl: "Observed consistently across 2 of 2 employed respondents; small subgroup size (n=2) limits generalization.",
      verified: 1,
      refs: [
        { submission_id: subIds[2], respondent_code: "RESP-1043", quote: "I work 22 hours a week in retail... evening shifts leave me exhausted for 8am lectures.", source_type: "form_answer" },
        { submission_id: subIds[4], respondent_code: "RESP-2012", quote: "Office hours are always between 1pm and 3pm when I'm commuting or working", source_type: "conversation_message" },
      ],
    },
    {
      cat: "ai_interpretation",
      title: "Instructional backlog may be triggering avoidance-based cramming cycles",
      desc: "Rather than reflecting low capability, deadline-driven study habits reported by students may be partly reinforced by cognitive overwhelm when unaddressed lecture gaps accumulate over several weeks.",
      conf: "exploratory",
      expl: "Contextual interpretation linking RESP-2011's clarification about lecture backlog overwhelm with RESP-1042's desire for weekly checkpoints. Not directly tested causally.",
      verified: 0,
      refs: [
        { submission_id: subIds[3], respondent_code: "RESP-2011", quote: "A mix of feeling overwhelmed by the backlog from fast lectures and only feeling real urgency a week before an exam.", source_type: "conversation_message" },
        { submission_id: subIds[1], respondent_code: "RESP-1042", quote: "Without weekly low-stakes quizzes I delay studying until 4 days before midterms.", source_type: "form_answer" },
      ],
    },
    {
      cat: "unverified_hypothesis",
      title: "Low-stakes weekly retrieval quizzes and evening virtual office hours could raise exam readiness",
      desc: "Introducing brief weekly active-recall checkpoints and asynchronous annotated exam walkthroughs may address both passive study habits and commuter access gaps simultaneously.",
      conf: "low",
      expl: "Unverified intervention hypothesis generated from observed barriers; requires controlled pilot testing before adoption.",
      verified: 0,
      refs: [
        { submission_id: subIds[5], respondent_code: "RESP-2013", quote: "I think I just reread my notes passively without testing myself.", source_type: "conversation_message" },
        { submission_id: subIds[4], respondent_code: "RESP-2012", quote: "there are almost no annotated solutions for past exams.", source_type: "conversation_message" },
      ],
    },
  ];

  for (const ins of insightsSeed) {
    db.prepare(
      `INSERT INTO ai_insights (id, project_id, workspace_id, category, title, description, confidence_level, confidence_explanation, evidence_refs_json, is_verified, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      newId(),
      p1Id,
      workspaceId,
      ins.cat,
      ins.title,
      ins.desc,
      ins.conf,
      ins.expl,
      JSON.stringify(ins.refs),
      ins.verified,
      daysAgo(1)
    );
  }

  // Seed 1 Complete 13-Section Report for Project 1
  const reportSections = [
    { key: "title", title: "1. Research Title", content: "University Student Academic Performance Study — Mixed-Mode Pilot Report (Sample Dataset)" },
    { key: "executive_summary", title: "2. Executive Summary", content: "Across 6 pilot submissions (3 traditional form, 3 AI conversational interviews), undergraduate academic struggles clustered around four actionable areas: rapid lecture pacing without worked examples (50%), deadline-driven or passive study routines (50%), scheduling conflicts between part-time work/commuting and support hours (33%), and overcrowded physical study resources (33%)." },
    { key: "objectives", title: "3. Research Objectives", content: "1. Identify primary instructional and self-regulation barriers to academic performance.\n2. Evaluate the practical accessibility and effectiveness of existing university academic support." },
    { key: "methodology", title: "4. Methodology", content: "Data was collected using CCR Forms in Respondent Choice mode, enabling participants to complete either a structured 7-item conditional form or an adaptive conversational interview grounded in five research dimensions. All original responses and transcripts were preserved verbatim prior to structured extraction." },
    { key: "respondent_overview", title: "5. Respondent Overview", content: "Total respondents: n = 6 (100% completion rate; 50% traditional form, 50% conversational interview). All responses were collected anonymously with explicit consent. Average completion duration was 4m 33s." },
    { key: "structured_findings", title: "6. Structured Findings", content: "• Instructional clarity: Students explicitly cited fast slide pacing and unworked derivations (RESP-1041, RESP-2011) and mismatches between lecture examples and multi-step exam problems (RESP-2012).\n• Self-regulation: Students reported deferring study until exams were imminent (RESP-1042, RESP-2011) or relying on passive rereading (RESP-2013).\n• Structural access: Working students (18–22 hrs/week) were excluded from midday office hours and fatigued for early classes (RESP-1043, RESP-2012)." },
    { key: "thematic_analysis", title: "7. Thematic Analysis", content: "1. Fast Lecture Pacing & Missing Worked Examples — 3 mentions (50%)\n2. Deadline-Driven & Passive Study Habits — 3 mentions (50%)\n3. Work & Commute Conflicts With Support Hours — 2 mentions (33.3%)\n4. Overcrowded Study Spaces & Support Bottlenecks — 2 mentions (33.3%)" },
    { key: "statistical_summaries", title: "8. Statistical Summaries", content: "Among traditional form respondents (n = 3):\n• Mean weekly self-study hours: 8.33 hours (median: 8.0, range: 7–10).\n• Mean coursework confidence (1–5 scale): 2.33 / 5.0 (median: 2.0).\n• Skipped >3 lectures this term: 66.7% (2 of 3).\nNote: Descriptive statistics only; sample size is too small for inferential significance testing." },
    { key: "contextual_insights", title: "9. Contextual Insights", content: "Adaptive follow-up questioning revealed nuance unavailable in single-choice answers: for example, RESP-2011 clarified that procrastination was not apathy, but avoidance triggered by accumulating uncomprehended lecture backlogs." },
    { key: "inferences_hypotheses", title: "10. Inferences and Hypotheses (Unverified)", content: "• [AI Interpretation] Lecture pacing backlogs may reinforce deadline-driven cramming.\n• [Unverified Hypothesis] Weekly low-stakes active-recall quizzes plus recorded evening Q&A sessions may improve both comprehension retention and commuter access." },
    { key: "limitations", title: "11. Limitations", content: "This report reflects a small pilot sample (n = 6, flagged as sample data) and cannot be generalized across all faculties. Self-reported study hours are subject to recall bias, and non-respondents may differ systematically." },
    { key: "recommendations", title: "12. Recommendations", content: "1. Publish step-by-step worked solutions and annotated past exam rubrics.\n2. Pilot weekly low-stakes practice quizzes to replace passive rereading.\n3. Offer at least one evening/online office-hour slot per core course for working and commuting students." },
    { key: "supporting_evidence", title: "13. Supporting Evidence", content: "• [RESP-1041]: \"Lectures move through derivations too fast without pausing, so I stopped going and tried to rewatch at 0.75x speed.\"\n• [RESP-2011]: \"A mix of feeling overwhelmed by the backlog from fast lectures and only feeling real urgency a week before an exam.\"\n• [RESP-2012]: \"Office hours are always between 1pm and 3pm when I'm commuting or working my part-time library job.\"\n• [RESP-2013]: \"Joining an informal study group in week 7 helped way more than anything else.\"" },
  ];

  db.prepare(
    `INSERT INTO reports (id, project_id, workspace_id, title, status, sections_json, generated_by, version, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'final', ?, 'ai', 1, ?, ?)`
  ).run(
    newId(),
    p1Id,
    workspaceId,
    "Student Academic Performance — Pilot Synthesis Report",
    JSON.stringify(reportSections),
    daysAgo(1),
    daysAgo(1)
  );

  // =========================================================================
  // DEMO PROJECT 2: Traditional Form Project (Remote Work Pulse)
  // =========================================================================
  const p2Id = newId();
  const f2Id = newId();
  const s2_1 = newId();

  db.prepare(
    `INSERT INTO projects (
      id, workspace_id, created_by, title, description, slug, folder_name, status,
      collection_mode, default_interface, is_demo, published_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'published', 'form_only', 'form', 1, ?, ?, ?)`
  ).run(
    p2Id,
    workspaceId,
    userId,
    "Remote Work Productivity & Wellbeing Pulse",
    "Quarterly organizational survey tracking focus time, asynchronous collaboration friction, and burnout indicators across distributed teams.",
    "remote-work-pulse",
    "Workplace Research",
    daysAgo(7),
    daysAgo(9),
    daysAgo(2)
  );

  db.prepare(
    `INSERT INTO project_settings (id, project_id, target_respondent_group, updated_at) VALUES (?, ?, ?, ?)`
  ).run(newId(), p2Id, "Full-time remote and hybrid employees", daysAgo(7));

  db.prepare(
    `INSERT INTO forms (id, project_id, title, description, version, updated_at) VALUES (?, ?, ?, ?, 1, ?)`
  ).run(f2Id, p2Id, "Remote Work Productivity & Wellbeing Pulse", "Anonymous 3-minute quarterly check-in.", daysAgo(7));

  db.prepare(
    `INSERT INTO form_sections (id, form_id, title, description, order_index, has_page_break) VALUES (?, ?, ?, ?, 0, 0)`
  ).run(s2_1, f2Id, "Weekly Rhythm & Collaboration", "Help us understand how meetings and tools affect deep work.");

  const p2q1 = newId();
  const p2q2 = newId();
  const p2q3 = newId();
  insertQ.run(p2q1, f2Id, s2_1, "rating", "Rate your ability to get uninterrupted deep work this week", "", "", 1, 0, JSON.stringify({ ratingMax: 5 }), null);
  insertQ.run(p2q2, f2Id, s2_1, "multiple_choice", "Which factors most fragmented your schedule?", "", "", 0, 1, "{}", null);
  ["Back-to-back video calls", "Constant chat notifications", "Unclear async handoffs", "Time zone overlap"].forEach((o, i) =>
    insertOpt.run(newId(), p2q2, o, o, i)
  );
  insertQ.run(p2q3, f2Id, s2_1, "long_text", "One change that would most improve your team's workflow", "", "Be specific...", 0, 2, "{}", null);

  // Add 2 demo submissions to Project 2
  const p2Subs = [
    { code: "RESP-3001", days: 5, rating: "3", factors: ["Back-to-back video calls", "Constant chat notifications"], note: "Protect Tuesday and Thursday mornings as no-meeting deep work blocks." },
    { code: "RESP-3002", days: 2, rating: "4", factors: ["Time zone overlap"], note: "Record product demos asynchronously instead of requiring live attendance across 4 time zones." },
  ];
  for (const ps of p2Subs) {
    const rId = newId();
    const sId = newId();
    const ts = daysAgo(ps.days);
    db.prepare(
      `INSERT INTO respondents (id, workspace_id, anonymous_code, is_anonymous, consent_given, consent_timestamp, created_at)
       VALUES (?, ?, ?, 1, 1, ?, ?)`
    ).run(rId, workspaceId, ps.code, ts, ts);
    db.prepare(
      `INSERT INTO submissions (id, project_id, workspace_id, respondent_id, collection_mode, status, processing_status, duration_seconds, summary, categories_json, is_demo, submitted_at)
       VALUES (?, ?, ?, ?, 'form', 'completed', 'processed', 142, ?, '["Workflow"]', 1, ?)`
    ).run(sId, p2Id, workspaceId, rId, `Deep work rating ${ps.rating}/5; flagged ${ps.factors.join(", ")}.`, ts);
    const insA = db.prepare(
      `INSERT INTO submission_answers (id, submission_id, question_id, raw_value, parsed_value_json, created_at) VALUES (?, ?, ?, ?, ?, ?)`
    );
    insA.run(newId(), sId, p2q1, ps.rating, JSON.stringify(Number(ps.rating)), ts);
    insA.run(newId(), sId, p2q2, ps.factors.join(", "), JSON.stringify(ps.factors), ts);
    insA.run(newId(), sId, p2q3, ps.note, JSON.stringify(ps.note), ts);
  }

  // Seed Audit Logs for Dashboard Recent Activity
  const auditEvents = [
    [daysAgo(10), "project.published", "project", p1Id, { title: "University Student Academic Performance Study" }],
    [daysAgo(7), "project.published", "project", p2Id, { title: "Remote Work Productivity & Wellbeing Pulse" }],
    [daysAgo(3), "submission.received", "submission", subIds[4], { mode: "conversational", project: "University Student Academic Performance Study" }],
    [daysAgo(1), "insights.processed", "project", p1Id, { themes: 4, insights: 4, title: "University Student Academic Performance Study" }],
    [daysAgo(1), "report.generated", "report", p1Id, { title: "Student Academic Performance — Pilot Synthesis Report" }],
  ] as const;

  for (const [ts, action, entityType, entityId, meta] of auditEvents) {
    db.prepare(
      `INSERT INTO audit_logs (id, workspace_id, user_id, action, entity_type, entity_id, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(newId(), workspaceId, userId, action, entityType, entityId, JSON.stringify(meta), ts);
  }

  globalThis.__ccrDbSeeded = true;
}
