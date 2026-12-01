import { NextResponse } from "next/server";
import { getFullProjectBySlug } from "@/lib/db/projects";
import { getDb } from "@/lib/db/sqlite";
import { getAuthSession } from "@/lib/auth";
import { isAiConfigured } from "@/lib/ai/provider";

export async function GET(
  req: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const full = getFullProjectBySlug(slug);
  if (!full) {
    return NextResponse.json({ error: "Collection project not found." }, { status: 404 });
  }

  const url = new URL(req.url);
  const preview = url.searchParams.get("preview") === "1";
  const providedCode = url.searchParams.get("code") ?? "";

  if (full.project.status !== "published" && !preview) {
    return NextResponse.json(
      {
        error:
          full.project.status === "closed"
            ? "This research study is no longer accepting responses."
            : "This project has not been published yet.",
        status: full.project.status,
      },
      { status: 403 }
    );
  }

  // Check deadline
  if (full.settings.deadline && !preview) {
    if (new Date(full.settings.deadline).getTime() < Date.now()) {
      return NextResponse.json(
        { error: "The collection deadline for this study has passed.", closed: true },
        { status: 403 }
      );
    }
  }

  // Check response limit
  if (full.settings.response_limit && !preview) {
    const db = getDb();
    const count = (
      db
        .prepare("SELECT COUNT(*) as c FROM submissions WHERE project_id = ?")
        .get(full.project.id) as { c: number }
    ).c;
    if (count >= full.settings.response_limit) {
      return NextResponse.json(
        { error: "This study has reached its maximum response limit.", closed: true },
        { status: 403 }
      );
    }
  }

  // Check auth requirement if researcher explicitly enabled it
  if (full.settings.require_auth && !preview) {
    const session = await getAuthSession();
    if (!session) {
      return NextResponse.json(
        { error: "Sign in is required by the researcher to participate in this study.", requiresAuth: true },
        { status: 401 }
      );
    }
  }

  // Check access code if configured
  const requiresAccessCode = Boolean(full.settings.access_code && !preview);
  const codeValid = !requiresAccessCode || providedCode === full.settings.access_code;

  if (!codeValid) {
    return NextResponse.json({
      requiresAccessCode: true,
      project: {
        id: full.project.id,
        title: full.project.title,
        description: full.project.description,
        slug: full.project.slug,
      },
    });
  }

  return NextResponse.json({
    requiresAccessCode: false,
    aiConfigured: isAiConfigured(),
    project: {
      id: full.project.id,
      title: full.project.title,
      description: full.project.description,
      slug: full.project.slug,
      collection_mode: full.project.collection_mode,
      default_interface: full.project.default_interface,
      cover_image_url: full.project.cover_image_url,
    },
    settings: {
      confirmation_message: full.settings.confirmation_message,
      consent_required: full.settings.consent_required,
      consent_text: full.settings.consent_text,
      ai_disclosure_text: full.settings.ai_disclosure_text,
      allow_anonymous: full.settings.allow_anonymous,
      target_respondent_group: full.settings.target_respondent_group,
      max_turns: full.settings.max_turns,
    },
    objectives: full.objectives.map((o) => ({ id: o.id, title: o.title })),
    dimensions: full.dimensions.map((d) => ({ id: d.id, name: d.name, priority: d.priority })),
    form: full.form,
    sections: full.sections,
    questions: full.questions,
    conditionalRules: full.conditionalRules,
  });
}
