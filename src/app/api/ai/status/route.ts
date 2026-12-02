import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthSession } from "@/lib/auth";
import {
  getAiUsageSummary,
  getRecentAiUsage,
  testProviderConnectivity,
  validateAiConfiguration,
} from "@/lib/ai/provider";

export async function GET() {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const config = await validateAiConfiguration();
  return NextResponse.json({
    config,
    usageSummary: getAiUsageSummary(),
    recentUsage: getRecentAiUsage().slice(0, 25),
  });
}

const testSchema = z.object({
  provider: z.enum(["gemini", "openai", "both"]).default("both"),
});

export async function POST(req: Request) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = testSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid test request" }, { status: 400 });
  }

  const targets =
    parsed.data.provider === "both"
      ? (["gemini", "openai"] as const)
      : ([parsed.data.provider] as const);

  const results = await Promise.all(
    targets.map((provider) => testProviderConnectivity(provider))
  );

  return NextResponse.json({
    ok: results.every((r) => r.ok),
    results,
    config: await validateAiConfiguration(),
  });
}
