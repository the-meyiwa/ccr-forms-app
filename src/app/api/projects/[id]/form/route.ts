import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthSession } from "@/lib/auth";
import { getDb, newId, nowIso, type SqlParam } from "@/lib/db/sqlite";
import { getFullProject } from "@/lib/db/projects";

const formSaveSchema = z.object({
  title: z.string().min(1).max(240),
  description: z.string().max(4000).default(""),
  cover_image_url: z.string().nullable().optional(),
  sections: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(1),
        description: z.string().default(""),
        has_page_break: z.boolean().default(false),
      })
    )
    .min(1),
  questions: z.array(
    z.object({
      id: z.string().min(1),
      section_id: z.string().min(1),
      type: z.enum([
        "short_text",
        "long_text",
        "single_choice",
        "multiple_choice",
        "dropdown",
        "number",
        "email",
        "phone",
        "date",
        "time",
        "rating",
        "linear_scale",
        "yes_no",
        "file_upload",
        "statement",
      ]),
      title: z.string().min(1),
      description: z.string().default(""),
      placeholder: z.string().default(""),
      required: z.boolean().default(false),
      validation: z.record(z.string(), z.unknown()).default({}),
      dimension_id: z.string().nullable().optional(),
      options: z
        .array(
          z.object({
            id: z.string().optional(),
            label: z.string().min(1),
            value: z.string().min(1),
          })
        )
        .default([]),
    })
  ),
  conditionalRules: z
    .array(
      z.object({
        id: z.string().optional(),
        source_question_id: z.string().min(1),
        operator: z.enum([
          "equals",
          "not_equals",
          "contains",
          "greater_than",
          "less_than",
          "is_answered",
        ]),
        value: z.string().default(""),
        action: z.enum(["show_question", "hide_question", "skip_to_section"]),
        target_id: z.string().min(1),
      })
    )
    .default([]),
});

export async function PUT(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  const full = await getFullProject(id, session.workspace.id);
  if (!full) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  try {
    const body = await req.json();
    const parsed = formSaveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid form data" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const db = await getDb();
    const ts = nowIso();
    const formId = full.form.id;

    const existingSectionIds = new Set(full.sections.map((s) => s.id));
    const existingQuestionIds = new Set(full.questions.map((q) => q.id));

    const stmts: Array<{ sql: string; params: SqlParam[] }> = [
      {
        sql: `UPDATE forms SET title = ?, description = ?, version = version + 1, updated_at = ? WHERE id = ?`,
        params: [data.title, data.description, ts, formId],
      },
      {
        sql: `UPDATE projects SET title = ?, description = ?, cover_image_url = COALESCE(?, cover_image_url), updated_at = ? WHERE id = ?`,
        params: [
          data.title,
          data.description,
          data.cover_image_url === undefined ? null : data.cover_image_url,
          ts,
          id,
        ],
      },
    ];

    const incomingSectionIds = new Set(data.sections.map((s) => s.id));
    for (const oldSec of full.sections) {
      if (!incomingSectionIds.has(oldSec.id)) {
        stmts.push({
          sql: "DELETE FROM form_sections WHERE id = ?",
          params: [oldSec.id],
        });
      }
    }

    data.sections.forEach((sec, idx) => {
      if (existingSectionIds.has(sec.id)) {
        stmts.push({
          sql: `UPDATE form_sections SET title = ?, description = ?, order_index = ?, has_page_break = ? WHERE id = ?`,
          params: [sec.title, sec.description, idx, sec.has_page_break ? 1 : 0, sec.id],
        });
      } else {
        stmts.push({
          sql: `INSERT INTO form_sections (id, form_id, title, description, order_index, has_page_break)
                VALUES (?, ?, ?, ?, ?, ?)`,
          params: [sec.id, formId, sec.title, sec.description, idx, sec.has_page_break ? 1 : 0],
        });
      }
    });

    const incomingQIds = new Set(data.questions.map((q) => q.id));
    for (const oldQ of full.questions) {
      if (!incomingQIds.has(oldQ.id)) {
        const cntRow = await db.queryOne<{ c: number }>(
          "SELECT COUNT(*) as c FROM submission_answers WHERE question_id = ?",
          oldQ.id
        );
        if (Number(cntRow?.c ?? 0) === 0) {
          stmts.push({
            sql: "DELETE FROM questions WHERE id = ?",
            params: [oldQ.id],
          });
        }
      }
    }

    data.questions.forEach((q, idx) => {
      if (existingQuestionIds.has(q.id)) {
        stmts.push({
          sql: `UPDATE questions
                SET section_id = ?, type = ?, title = ?, description = ?, placeholder = ?,
                    required = ?, order_index = ?, validation_json = ?, dimension_id = ?
                WHERE id = ?`,
          params: [
            q.section_id,
            q.type,
            q.title,
            q.description,
            q.placeholder,
            q.required ? 1 : 0,
            idx,
            JSON.stringify(q.validation ?? {}),
            q.dimension_id ?? null,
            q.id,
          ],
        });
      } else {
        stmts.push({
          sql: `INSERT INTO questions (id, form_id, section_id, type, title, description, placeholder, required, order_index, validation_json, dimension_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          params: [
            q.id,
            formId,
            q.section_id,
            q.type,
            q.title,
            q.description,
            q.placeholder,
            q.required ? 1 : 0,
            idx,
            JSON.stringify(q.validation ?? {}),
            q.dimension_id ?? null,
          ],
        });
      }

      stmts.push({
        sql: "DELETE FROM question_options WHERE question_id = ?",
        params: [q.id],
      });
      q.options.forEach((opt, oIdx) => {
        stmts.push({
          sql: `INSERT INTO question_options (id, question_id, label, value, order_index)
                VALUES (?, ?, ?, ?, ?)`,
          params: [opt.id || newId(), q.id, opt.label, opt.value, oIdx],
        });
      });
    });

    stmts.push({
      sql: "DELETE FROM conditional_rules WHERE form_id = ?",
      params: [formId],
    });
    for (const rule of data.conditionalRules) {
      if (!incomingQIds.has(rule.source_question_id)) continue;
      stmts.push({
        sql: `INSERT INTO conditional_rules (id, form_id, source_question_id, operator, value, action, target_id)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
        params: [
          rule.id || newId(),
          formId,
          rule.source_question_id,
          rule.operator,
          rule.value,
          rule.action,
          rule.target_id,
        ],
      });
    }

    await db.batch(stmts);

    const updated = await getFullProject(id, session.workspace.id);
    return NextResponse.json(updated);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save form" },
      { status: 500 }
    );
  }
}
