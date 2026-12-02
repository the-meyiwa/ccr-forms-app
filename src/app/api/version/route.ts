import { NextResponse } from "next/server";
import { getEnvVar } from "@/lib/cloudflare-env";
import {
  CLIENT_APP_VERSION,
  CLIENT_BUILD_ID,
  CLIENT_DEPLOYED_AT,
  parseReleaseNotes,
} from "@/lib/version";

export async function GET() {
  const [version, buildId, deployedAt, rawNotes] = await Promise.all([
    getEnvVar("NEXT_PUBLIC_APP_VERSION"),
    getEnvVar("NEXT_PUBLIC_BUILD_ID"),
    getEnvVar("NEXT_PUBLIC_DEPLOYED_AT"),
    getEnvVar("APP_RELEASE_NOTES"),
  ]);

  return NextResponse.json(
    {
      version: version || CLIENT_APP_VERSION,
      buildId: buildId || CLIENT_BUILD_ID,
      deployedAt: deployedAt || CLIENT_DEPLOYED_AT,
      releaseNotes: parseReleaseNotes(rawNotes),
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      },
    }
  );
}
