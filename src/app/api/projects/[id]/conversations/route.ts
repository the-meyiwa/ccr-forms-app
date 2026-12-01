import { NextResponse } from "next/server";
import { getAuthSession } from "@/lib/auth";
import { getDb } from "@/lib/db/sqlite";
import { getFullProject } from "@/lib/db/projects";
import { safeJsonParse } from "@/lib/utils";
import type { CoverageLevel } from "@/types/domain";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  const full = getFullProject(id, session.workspace.id);
  if (!full) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const db = getDb();
  const sessions = db
    .prepare(
      `SELECT cs.*, r.anonymous_code, s.id as submission_id, s.summary, s.is_demo
       FROM collection_sessions cs
       JOIN respondents r ON r.id = cs.respondent_id
       LEFT JOIN submissions s ON s.session_id = cs.id
       WHERE cs.project_id = ? AND cs.workspace_id = ?
       ORDER BY cs.started_at DESC`
    )
    .all(id, session.workspace.id) as Array<Record<string, unknown>>;

  const enriched = sessions.map((s) => {
    const sessId = String(s.id);
    const messages = db
      .prepare(
        `SELECT id, role, content, dimension_id, is_clarification, created_at
         FROM conversation_messages WHERE session_id = ? ORDER BY created_at ASC`
      )
      .all(sessId) as Array<Record<string, unknown>>;

    const contextItems = db
      .prepare(
        `SELECT * FROM session_context WHERE session_id = ? ORDER BY created_at ASC`
      )
      .all(sessId) as Array<Record<string, unknown>>;

    return {
      id: sessId,
      submission_id: s.submission_id ? String(s.submission_id) : null,
      respondent_code: String(s.anonymous_code),
      status: String(s.status),
      turn_count: Number(s.turn_count),
      summary: s.summary ? String(s.summary) : null,
      is_demo: Boolean(s.is_demo),
      coverage: safeJsonParse<Record<string, CoverageLevel>>(
        String(s.coverage_json ?? "{}"),
        {}
      ),
      started_at: String(s.started_at),
      completed_at: s.completed_at ? String(s.completed_at) : null,
      messages: messages.map((m) => ({
        id: String(m.id),
        role: String(m.role),
        content: String(m.content),
        dimension_id: m.dimension_id ? String(m.dimension_id) : null,
        is_clarification: Boolean(m.is_clarification),
        created_at: String(m.created_at),
      })),
      contextItems: contextItems.map((c) => ({
        id: String(c.id),
        category: String(c.category),
        description: String(c.description),
        evidence_quote: String(c.evidence_quote ?? ""),
        provenance_type: String(c.provenance_type),
        confidence: String(c.confidence),
        dimension_id: c.dimension_id ? String(c.dimension_id) : null,
        created_at: String(c.created_at),
      })),
    };
  });

  return NextResponse.json({
    dimensions: full.dimensions,
    conversations: enriched,
  });
}
