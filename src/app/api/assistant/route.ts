import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthSession } from "@/lib/auth";
import { getDb, newId, nowIso, logAudit, type SqlParam } from "@/lib/db/sqlite";
import { createProjectRecord, getFullProject } from "@/lib/db/projects";
import { runResearchAssistantTurn } from "@/lib/ai/services/research-assistant";
import { generateResearchReport } from "@/lib/ai/services/analysis-and-reports";
import { isAiConfigured } from "@/lib/ai/provider";
import { safeJsonParse } from "@/lib/utils";
import { buildServerTimingHeader, recordServerMetric } from "@/lib/server-perf";
import type { AssistantActionProposal, QuestionType } from "@/types/domain";

export async function GET(req: Request) {
  const startedAt = performance.now();
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = await getDb();
  const url = new URL(req.url);
  const conversationId = url.searchParams.get("conversationId");

  const dbStart = performance.now();
  const [convRows, msgRows, aiConfigured] = await Promise.all([
    db.queryAll(
      `SELECT ac.*, p.title as project_title
       FROM assistant_conversations ac
       LEFT JOIN projects p ON p.id = ac.project_id
       WHERE ac.workspace_id = ?
       ORDER BY ac.updated_at DESC
       LIMIT 40`,
      session.workspace.id
    ),
    conversationId
      ? db.queryAll(
          `SELECT am.* FROM assistant_messages am
           JOIN assistant_conversations ac ON ac.id = am.conversation_id
           WHERE am.conversation_id = ? AND ac.workspace_id = ?
           ORDER BY am.created_at ASC`,
          conversationId,
          session.workspace.id
        )
      : Promise.resolve([]),
    isAiConfigured(),
  ]);
  const dbMs = performance.now() - dbStart;

  const conversations = convRows.map((c) => ({
    id: String(c.id),
    workspace_id: String(c.workspace_id),
    project_id: c.project_id ? String(c.project_id) : null,
    project_title: c.project_title ? String(c.project_title) : null,
    title: String(c.title),
    created_at: String(c.created_at),
    updated_at: String(c.updated_at),
  }));

  const messages = msgRows.map((m) => ({
    id: String(m.id),
    conversation_id: String(m.conversation_id),
    role: String(m.role),
    content: String(m.content),
    proposed_action: safeJsonParse<AssistantActionProposal | null>(
      m.proposed_action_json ? String(m.proposed_action_json) : null,
      null
    ),
    action_status: String(m.action_status),
    created_at: String(m.created_at),
  }));

  const queryCount = conversationId ? 2 : 1;
  const totalMs = performance.now() - startedAt;
  recordServerMetric({
    route: "/api/assistant",
    totalMs,
    dbMs,
    queryCount,
    status: 200,
    cacheHit: false,
  });

  return NextResponse.json(
    {
      aiConfigured,
      conversations,
      messages,
    },
    {
      headers: {
        "Server-Timing": buildServerTimingHeader({ totalMs, dbMs, queryCount }),
      },
    }
  );
}

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("message"),
    conversationId: z.string().nullable().optional(),
    projectId: z.string().nullable().optional(),
    content: z.string().min(1).max(4000),
  }),
  z.object({
    action: z.literal("execute_action"),
    messageId: z.string(),
    overridePayload: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({
    action: z.literal("dismiss_action"),
    messageId: z.string(),
  }),
  z.object({
    action: z.literal("delete_conversation"),
    conversationId: z.string(),
  }),
]);

export async function POST(req: Request) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = postSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid assistant request" },
        { status: 400 }
      );
    }

    const db = await getDb();
    const d = parsed.data;

    if (d.action === "delete_conversation") {
      await db.execute(
        "DELETE FROM assistant_conversations WHERE id = ? AND workspace_id = ?",
        d.conversationId,
        session.workspace.id
      );
      return NextResponse.json({ ok: true });
    }

    if (d.action === "dismiss_action") {
      await db.execute(
        `UPDATE assistant_messages SET action_status = 'dismissed'
         WHERE id = ? AND conversation_id IN (SELECT id FROM assistant_conversations WHERE workspace_id = ?)`,
        d.messageId,
        session.workspace.id
      );
      return NextResponse.json({ ok: true });
    }

    if (d.action === "execute_action") {
      if (session.workspace.role === "viewer") {
        return NextResponse.json(
          { error: "Viewers have read-only access and cannot apply project mutations." },
          { status: 403 }
        );
      }
      const msgRow = await db.queryOne(
        `SELECT am.*, ac.workspace_id
         FROM assistant_messages am
         JOIN assistant_conversations ac ON ac.id = am.conversation_id
         WHERE am.id = ? AND ac.workspace_id = ?`,
        d.messageId,
        session.workspace.id
      );

      if (!msgRow) {
        return NextResponse.json({ error: "Message not found" }, { status: 404 });
      }
      if (msgRow.action_status === "applied") {
        return NextResponse.json(
          { error: "This action has already been applied." },
          { status: 400 }
        );
      }

      const proposal = safeJsonParse<AssistantActionProposal | null>(
        msgRow.proposed_action_json ? String(msgRow.proposed_action_json) : null,
        null
      );
      if (!proposal) {
        return NextResponse.json(
          { error: "No action attached to this message" },
          { status: 400 }
        );
      }

      const payload = { ...proposal.payload, ...(d.overridePayload ?? {}) };
      let resultMeta: Record<string, unknown> = {};

      if (proposal.action_type === "create_project") {
        const bp = payload as {
          title?: string;
          description?: string;
          collection_mode?: "form_only" | "conversational_only" | "both";
          default_interface?: "form" | "conversational";
          target_respondent_group?: string;
          conversation_tone?:
            | "neutral_academic"
            | "warm_empathetic"
            | "concise_direct"
            | "exploratory";
          objectives?: Array<{ title: string; description?: string }>;
          dimensions?: Array<{
            name: string;
            description?: string;
            priority?: "required" | "optional" | "exploratory";
            exploration_prompts?: string[];
          }>;
          sections?: Array<{
            title: string;
            description?: string;
            questions?: Array<{
              type: QuestionType;
              title: string;
              description?: string;
              placeholder?: string;
              required?: boolean;
              options?: string[];
              validation?: Record<string, unknown>;
            }>;
          }>;
        };

        const created = await createProjectRecord({
          workspaceId: session.workspace.id,
          userId: session.user.id,
          title: bp.title?.trim() || "AI Generated Research Project",
          description: bp.description ?? "",
          collectionMode: bp.collection_mode ?? "both",
          defaultInterface: bp.default_interface ?? "conversational",
          targetRespondentGroup: bp.target_respondent_group ?? "",
          conversationTone: bp.conversation_tone ?? "neutral_academic",
          objectives: bp.objectives ?? [],
          dimensions: bp.dimensions ?? [],
          sections: bp.sections ?? [],
        });

        resultMeta = {
          projectId: created.project.id,
          projectTitle: created.project.title,
        };
      } else if (proposal.action_type === "add_questions") {
        const projectId = String(payload.project_id ?? "");
        const full = await getFullProject(projectId, session.workspace.id);
        if (!full) {
          return NextResponse.json(
            { error: "Target project not found" },
            { status: 404 }
          );
        }
        const sectionId = full.sections[full.sections.length - 1]?.id;
        if (!sectionId) {
          return NextResponse.json(
            { error: "Project form has no section" },
            { status: 400 }
          );
        }
        const qs =
          (payload.questions as Array<{
            type?: QuestionType;
            title: string;
            description?: string;
            required?: boolean;
            options?: string[];
            validation?: Record<string, unknown>;
          }>) ?? [];

        const stmts: Array<{ sql: string; params: SqlParam[] }> = [];
        let nextOrder = full.questions.length;
        for (const q of qs) {
          const qId = newId();
          stmts.push({
            sql: `INSERT INTO questions (id, form_id, section_id, type, title, description, placeholder, required, order_index, validation_json)
                  VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, ?)`,
            params: [
              qId,
              full.form.id,
              sectionId,
              q.type ?? "long_text",
              q.title,
              q.description ?? "",
              q.required ? 1 : 0,
              nextOrder++,
              JSON.stringify(q.validation ?? {}),
            ],
          });
          (q.options ?? []).forEach((opt, idx) => {
            stmts.push({
              sql: `INSERT INTO question_options (id, question_id, label, value, order_index) VALUES (?, ?, ?, ?, ?)`,
              params: [newId(), qId, opt, opt, idx],
            });
          });
        }
        stmts.push({
          sql: "UPDATE projects SET updated_at = ? WHERE id = ?",
          params: [nowIso(), projectId],
        });
        await db.batch(stmts);
        resultMeta = { projectId, addedCount: qs.length };
      } else if (proposal.action_type === "update_collection_mode") {
        const projectId = String(payload.project_id ?? "");
        const full = await getFullProject(projectId, session.workspace.id);
        if (!full) {
          return NextResponse.json(
            { error: "Target project not found" },
            { status: 404 }
          );
        }
        const mode = String(payload.collection_mode ?? "both");
        const def = String(payload.default_interface ?? "conversational");
        await db.execute(
          "UPDATE projects SET collection_mode = ?, default_interface = ?, updated_at = ? WHERE id = ?",
          mode,
          def,
          nowIso(),
          projectId
        );
        resultMeta = { projectId, collection_mode: mode };
      } else if (proposal.action_type === "update_research_config") {
        const projectId = String(payload.project_id ?? "");
        const full = await getFullProject(projectId, session.workspace.id);
        if (!full) {
          return NextResponse.json(
            { error: "Target project not found" },
            { status: 404 }
          );
        }
        const addObjectives =
          (payload.add_objectives as Array<{ title: string; description?: string }>) ?? [];
        const addDimensions =
          (payload.add_dimensions as Array<{
            name: string;
            description?: string;
            priority?: "required" | "optional" | "exploratory";
            exploration_prompts?: string[];
          }>) ?? [];

        const tsNow = nowIso();
        const stmts: Array<{ sql: string; params: SqlParam[] }> = [];
        let objOrder = full.objectives.length;
        for (const obj of addObjectives) {
          if (!obj?.title?.trim()) continue;
          stmts.push({
            sql: `INSERT INTO research_objectives (id, project_id, title, description, order_index, created_at)
                  VALUES (?, ?, ?, ?, ?, ?)`,
            params: [
              newId(),
              projectId,
              obj.title.trim(),
              obj.description?.trim() ?? "",
              objOrder++,
              tsNow,
            ],
          });
        }
        let dimOrder = full.dimensions.length;
        for (const dim of addDimensions) {
          if (!dim?.name?.trim()) continue;
          stmts.push({
            sql: `INSERT INTO research_dimensions (id, project_id, name, description, priority, exploration_prompts_json, order_index, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            params: [
              newId(),
              projectId,
              dim.name.trim(),
              dim.description?.trim() ?? "",
              dim.priority ?? "exploratory",
              JSON.stringify(dim.exploration_prompts ?? []),
              dimOrder++,
              tsNow,
            ],
          });
        }
        if (stmts.length > 0) {
          stmts.push({
            sql: "UPDATE projects SET updated_at = ? WHERE id = ?",
            params: [tsNow, projectId],
          });
          await db.batch(stmts);
        }
        resultMeta = {
          projectId,
          addedObjectives: addObjectives.length,
          addedDimensions: addDimensions.length,
        };
      } else if (proposal.action_type === "generate_report") {
        const projectId = String(payload.project_id ?? "");
        const generated = await generateResearchReport({
          projectId,
          workspaceId: session.workspace.id,
          userId: session.user.id,
        });
        resultMeta = { projectId, reportId: generated.reportId };
      }

      await db.execute(
        "UPDATE assistant_messages SET action_status = 'applied' WHERE id = ?",
        d.messageId
      );

      await logAudit({
        workspaceId: session.workspace.id,
        userId: session.user.id,
        action: `assistant.${proposal.action_type}`,
        entityType: "assistant",
        entityId: String(resultMeta.projectId ?? d.messageId),
        metadata: resultMeta,
      });

      return NextResponse.json({ ok: true, ...resultMeta });
    }

    let convId = d.conversationId ?? null;
    const ts = nowIso();

    if (!convId) {
      convId = newId();
      const title =
        d.content.trim().length > 52
          ? `${d.content.trim().slice(0, 50)}…`
          : d.content.trim();
      await db.execute(
        `INSERT INTO assistant_conversations (id, workspace_id, project_id, user_id, title, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        convId,
        session.workspace.id,
        d.projectId ?? null,
        session.user.id,
        title,
        ts,
        ts
      );
    } else {
      const existing = await db.queryOne<{ id: string; project_id: string | null }>(
        "SELECT id, project_id FROM assistant_conversations WHERE id = ? AND workspace_id = ?",
        convId,
        session.workspace.id
      );
      if (!existing) {
        return NextResponse.json(
          { error: "Conversation not found" },
          { status: 404 }
        );
      }
      if (d.projectId !== undefined && d.projectId !== existing.project_id) {
        await db.execute(
          "UPDATE assistant_conversations SET project_id = ?, updated_at = ? WHERE id = ?",
          d.projectId ?? null,
          ts,
          convId
        );
      }
    }

    const convRow = (await db.queryOne<{ project_id: string | null }>(
      "SELECT project_id FROM assistant_conversations WHERE id = ?",
      convId
    ))!;

    const userMsgId = newId();
    await db.execute(
      `INSERT INTO assistant_messages (id, conversation_id, role, content, action_status, created_at)
       VALUES (?, ?, 'user', ?, 'none', ?)`,
      userMsgId,
      convId,
      d.content.trim(),
      ts
    );

    const history = (
      await db.queryAll(
        "SELECT role, content FROM assistant_messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 8",
        convId
      )
    )
      .reverse()
      .map((m) => ({ role: String(m.role), content: String(m.content) }));

    const turn = await runResearchAssistantTurn({
      workspaceId: session.workspace.id,
      projectId: convRow.project_id,
      userMessage: d.content.trim(),
      recentHistory: history,
    });

    const aiMsgId = newId();
    const aiTs = nowIso();
    await db.batch([
      {
        sql: `INSERT INTO assistant_messages (id, conversation_id, role, content, proposed_action_json, action_status, created_at)
              VALUES (?, ?, 'assistant', ?, ?, ?, ?)`,
        params: [
          aiMsgId,
          convId,
          turn.reply,
          turn.proposedAction ? JSON.stringify(turn.proposedAction) : null,
          turn.proposedAction ? "pending" : "none",
          aiTs,
        ],
      },
      {
        sql: "UPDATE assistant_conversations SET updated_at = ? WHERE id = ?",
        params: [aiTs, convId],
      },
    ]);

    return NextResponse.json({
      conversationId: convId,
      simulated: turn.simulated,
      userMessage: {
        id: userMsgId,
        conversation_id: convId,
        role: "user",
        content: d.content.trim(),
        proposed_action: null,
        action_status: "none",
        created_at: ts,
      },
      assistantMessage: {
        id: aiMsgId,
        conversation_id: convId,
        role: "assistant",
        content: turn.reply,
        proposed_action: turn.proposedAction,
        action_status: turn.proposedAction ? "pending" : "none",
        created_at: aiTs,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Assistant error" },
      { status: 500 }
    );
  }
}
