import { NextResponse } from "next/server";
import { getAuthSession } from "@/lib/auth";
import { getFullProject } from "@/lib/db/projects";
import { generateResearchBlueprint } from "@/lib/ai/services/question-generation";

export async function POST(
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

  const body = await req.json().catch(() => ({}));
  const prompt =
    typeof body.prompt === "string" && body.prompt.trim().length > 0
      ? body.prompt.trim()
      : `${full.project.title}: ${full.project.description}`;

  const { blueprint, simulated } = await generateResearchBlueprint(prompt);
  return NextResponse.json({
    simulated,
    objectives: blueprint.objectives,
    dimensions: blueprint.dimensions,
    target_respondent_group: blueprint.target_respondent_group,
    conversation_tone: blueprint.conversation_tone,
    max_turns: blueprint.max_turns,
    completion_criteria: blueprint.completion_criteria,
  });
}
