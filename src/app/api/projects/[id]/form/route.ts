import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthSession } from "@/lib/auth";
import { getDb, newId, nowIso } from "@/lib/db/sqlite";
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
  const full = getFullProject(id, session.workspace.id);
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
    const db = getDb();
    const ts = nowIso();
    const formId = full.form.id;

    db.exec("BEGIN");
    try {
      db.prepare(
        `UPDATE forms SET title = ?, description = ?, version = version + 1, updated_at = ? WHERE id = ?`
      ).run(data.title, data.description, ts, formId);

      db.prepare(
        `UPDATE projects SET title = ?, description = ?, cover_image_url = COALESCE(?, cover_image_url), updated_at = ? WHERE id = ?`
      ).run(
        data.title,
        data.description,
        data.cover_image_url === undefined ? null : data.cover_image_url,
        ts,
        id
      );

      // Sync sections (preserve existing IDs where present)
      const incomingSectionIds = new Set(data.sections.map((s) => s.id));
      for (const oldSec of full.sections) {
        if (!incomingSectionIds.has(oldSec.id)) {
          db.prepare("DELETE FROM form_sections WHERE id = ?").run(oldSec.id);
        }
      }
      data.sections.forEach((sec, idx) => {
        const exists = db
          .prepare("SELECT id FROM form_sections WHERE id = ?")
          .get(sec.id);
        if (exists) {
          db.prepare(
            `UPDATE form_sections SET title = ?, description = ?, order_index = ?, has_page_break = ? WHERE id = ?`
          ).run(sec.title, sec.description, idx, sec.has_page_break ? 1 : 0, sec.id);
        } else {
          db.prepare(
            `INSERT INTO form_sections (id, form_id, title, description, order_index, has_page_break)
             VALUES (?, ?, ?, ?, ?, ?)`
          ).run(sec.id, formId, sec.title, sec.description, idx, sec.has_page_break ? 1 : 0);
        }
      });

      // Sync questions (preserve IDs so historical submission_answers never lose references)
      const incomingQIds = new Set(data.questions.map((q) => q.id));
      for (const oldQ of full.questions) {
        if (!incomingQIds.has(oldQ.id)) {
          // Only delete if no historical answers exist; otherwise keep orphaned-safe or delete cleanly
          const ansCount = (
            db
              .prepare(
                "SELECT COUNT(*) as c FROM submission_answers WHERE question_id = ?"
              )
              .get(oldQ.id) as { c: number }
          ).c;
          if (ansCount === 0) {
            db.prepare("DELETE FROM questions WHERE id = ?").run(oldQ.id);
          }
        }
      }

      data.questions.forEach((q, idx) => {
        const exists = db
          .prepare("SELECT id FROM questions WHERE id = ?")
          .get(q.id);
        if (exists) {
          db.prepare(
            `UPDATE questions
             SET section_id = ?, type = ?, title = ?, description = ?, placeholder = ?,
                 required = ?, order_index = ?, validation_json = ?, dimension_id = ?
             WHERE id = ?`
          ).run(
            q.section_id,
            q.type,
            q.title,
            q.description,
            q.placeholder,
            q.required ? 1 : 0,
            idx,
            JSON.stringify(q.validation ?? {}),
            q.dimension_id ?? null,
            q.id
          );
        } else {
          db.prepare(
            `INSERT INTO questions (id, form_id, section_id, type, title, description, placeholder, required, order_index, validation_json, dimension_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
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
            q.dimension_id ?? null
          );
        }

        // Replace options for this question
        db.prepare("DELETE FROM question_options WHERE question_id = ?").run(q.id);
        q.options.forEach((opt, oIdx) => {
          db.prepare(
            `INSERT INTO question_options (id, question_id, label, value, order_index)
             VALUES (?, ?, ?, ?, ?)`
          ).run(opt.id || newId(), q.id, opt.label, opt.value, oIdx);
        });
      });

      // Replace conditional rules
      db.prepare("DELETE FROM conditional_rules WHERE form_id = ?").run(formId);
      for (const rule of data.conditionalRules) {
        if (!incomingQIds.has(rule.source_question_id)) continue;
        db.prepare(
          `INSERT INTO conditional_rules (id, form_id, source_question_id, operator, value, action, target_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(
          rule.id || newId(),
          formId,
          rule.source_question_id,
          rule.operator,
          rule.value,
          rule.action,
          rule.target_id
        );
      }

      db.exec("COMMIT");
    } catch (innerErr) {
      db.exec("ROLLBACK");
      throw innerErr;
    }

    const updated = getFullProject(id, session.workspace.id);
    return NextResponse.json(updated);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save form" },
      { status: 500 }
    );
  }
}
