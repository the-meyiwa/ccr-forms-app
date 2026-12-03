export interface AppVersionMetadata {
  version: string;
  buildId: string;
  deployedAt: string;
  releaseNotes: string[];
}

/**
 * Client-embedded build metadata (injected at build time via NEXT_PUBLIC_*).
 * Used to detect when a newer server deployment becomes available.
 */
export const CLIENT_APP_VERSION =
  process.env.NEXT_PUBLIC_APP_VERSION || "1.3.1";

export const CLIENT_BUILD_ID =
  process.env.NEXT_PUBLIC_BUILD_ID || "ccr-20261203-v131";

export const CLIENT_DEPLOYED_AT =
  process.env.NEXT_PUBLIC_DEPLOYED_AT || "2026-12-03T09:33:00Z";

/**
 * Parse deployment-supplied release notes (never invented automatically).
 * Accepts JSON array or newline/pipe-separated bullet items from APP_RELEASE_NOTES.
 */
export function parseReleaseNotes(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  const trimmed = raw.trim();
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed
          .map((x) => String(x).trim())
          .filter((x) => x.length > 0)
          .slice(0, 8);
      }
    } catch {
      // fall through
    }
  }
  return trimmed
    .split(/\r?\n|\|/)
    .map((line) => line.replace(/^[-•*]\s*/, "").trim())
    .filter((line) => line.length > 0)
    .slice(0, 8);
}
