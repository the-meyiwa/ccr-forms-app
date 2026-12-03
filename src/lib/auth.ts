import crypto from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { getDb, newId, nowIso, logAudit, type DbClient } from "@/lib/db/sqlite";
import { getEnvVar } from "@/lib/cloudflare-env";
import { slugify } from "@/lib/utils";
import type { User, Workspace } from "@/types/domain";

export const SESSION_COOKIE_NAME = "ccr_session";
const SESSION_TTL_DAYS = 14;

export interface SessionContext {
  sessionId: string;
  user: User;
  workspace: Workspace;
  workspaces: Workspace[];
  role: "owner" | "admin" | "researcher" | "viewer";
}

function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

export async function generateUniqueHandle(
  db: DbClient,
  baseInput: string,
  excludeUserId?: string
): Promise<string> {
  const base = slugify(baseInput).slice(0, 32) || "researcher";
  let candidate = base;
  for (let i = 0; i < 20; i++) {
    const existing = await db.queryOne<{ id: string }>(
      "SELECT id FROM users WHERE handle = ?",
      candidate
    );
    if (!existing || (excludeUserId && existing.id === excludeUserId)) {
      return candidate;
    }
    candidate = `${base}-${Math.floor(100 + Math.random() * 899)}`;
  }
  return `${base}-${crypto.randomBytes(3).toString("hex")}`;
}

export async function generateUniqueWorkspaceSlug(
  db: DbClient,
  baseInput: string,
  excludeWorkspaceId?: string
): Promise<string> {
  const base = slugify(baseInput).slice(0, 40) || "workspace";
  let candidate = base;
  for (let i = 0; i < 20; i++) {
    const existing = await db.queryOne<{ id: string }>(
      "SELECT id FROM workspaces WHERE slug = ?",
      candidate
    );
    if (!existing || (excludeWorkspaceId && existing.id === excludeWorkspaceId)) {
      return candidate;
    }
    candidate = `${base}-${Math.floor(100 + Math.random() * 899)}`;
  }
  return `${base}-${crypto.randomBytes(3).toString("hex")}`;
}

function mapUser(row: Record<string, unknown>, fallbackHandle: string): User {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    handle: row.handle ? String(row.handle) : fallbackHandle,
    avatar_url: row.avatar_url ? String(row.avatar_url) : null,
    bio: row.bio ? String(row.bio) : "",
    affiliation: row.affiliation ? String(row.affiliation) : "",
    research_interests: row.research_interests ? String(row.research_interests) : "",
    intended_use: row.intended_use ? String(row.intended_use) : null,
    is_public: row.is_public === undefined ? true : Boolean(row.is_public),
    onboarding_completed: Boolean(row.onboarding_completed),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function mapWorkspace(row: Record<string, unknown>): Workspace {
  return {
    id: String(row.id),
    name: String(row.name),
    slug: String(row.slug),
    description: row.description ? String(row.description) : "",
    is_public: row.is_public === undefined ? true : Boolean(row.is_public),
    owner_id: String(row.owner_id),
    role: row.role ? (String(row.role) as Workspace["role"]) : undefined,
    project_count:
      row.project_count !== undefined ? Number(row.project_count) : undefined,
    member_count:
      row.member_count !== undefined ? Number(row.member_count) : undefined,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export async function listUserWorkspaces(
  db: DbClient,
  userId: string
): Promise<Workspace[]> {
  const rows = await db.queryAll(
    `SELECT w.*, wm.role,
            (SELECT COUNT(*) FROM projects p WHERE p.workspace_id = w.id) as project_count,
            (SELECT COUNT(*) FROM workspace_members m WHERE m.workspace_id = w.id) as member_count
     FROM workspaces w
     JOIN workspace_members wm ON wm.workspace_id = w.id
     WHERE wm.user_id = ?
     ORDER BY wm.created_at ASC`,
    userId
  );
  return rows.map(mapWorkspace);
}

export async function createSessionForUser(
  userId: string,
  activeWorkspaceId?: string | null
): Promise<string> {
  const db = await getDb();
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(
    Date.now() + SESSION_TTL_DAYS * 86_400_000
  ).toISOString();

  let wsId = activeWorkspaceId ?? null;
  if (!wsId) {
    const firstWs = await db.queryOne<{ workspace_id: string }>(
      "SELECT workspace_id FROM workspace_members WHERE user_id = ? ORDER BY created_at ASC LIMIT 1",
      userId
    );
    wsId = firstWs?.workspace_id ?? null;
  }

  await db.execute(
    `INSERT INTO auth_sessions (id, user_id, token_hash, active_workspace_id, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    newId(),
    userId,
    tokenHash,
    wsId,
    expiresAt,
    nowIso()
  );

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: new Date(expiresAt),
  });

  return rawToken;
}

export async function clearSession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (token) {
    const db = await getDb();
    await db.execute(
      "DELETE FROM auth_sessions WHERE token_hash = ?",
      hashToken(token)
    );
  }
  cookieStore.delete(SESSION_COOKIE_NAME);
}

async function loadAuthSessionUncached(): Promise<SessionContext | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const db = await getDb();
  const sess = await db.queryOne(
    `SELECT s.id as session_id, s.user_id, s.active_workspace_id, s.expires_at, u.*
     FROM auth_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`,
    hashToken(token)
  );

  if (!sess) return null;
  if (new Date(String(sess.expires_at)).getTime() < Date.now()) {
    await db.execute(
      "DELETE FROM auth_sessions WHERE token_hash = ?",
      hashToken(token)
    );
    return null;
  }

  const sessionId = String(sess.session_id);
  const userId = String(sess.user_id);

  // Lazily assign a unique public handle if an older user record lacks one
  let handle = sess.handle ? String(sess.handle) : "";
  if (!handle) {
    handle = await generateUniqueHandle(db, String(sess.name || "researcher"), userId);
    await db.execute("UPDATE users SET handle = ? WHERE id = ?", handle, userId);
  }

  const user = mapUser(sess, handle);
  let workspaces = await listUserWorkspaces(db, userId);

  if (workspaces.length === 0) {
    const wsId = newId();
    const ts = nowIso();
    const wsName = `${user.name}'s Workspace`;
    const slug = await generateUniqueWorkspaceSlug(db, wsName);
    await db.batch([
      {
        sql: `INSERT INTO workspaces (id, name, slug, description, is_public, owner_id, created_at, updated_at)
              VALUES (?, ?, ?, '', 1, ?, ?, ?)`,
        params: [wsId, wsName, slug, userId, ts, ts],
      },
      {
        sql: `INSERT INTO workspace_members (id, workspace_id, user_id, role, created_at)
              VALUES (?, ?, ?, 'owner', ?)`,
        params: [newId(), wsId, userId, ts],
      },
      {
        sql: "UPDATE auth_sessions SET active_workspace_id = ? WHERE id = ?",
        params: [wsId, sessionId],
      },
    ]);
    workspaces = await listUserWorkspaces(db, userId);
  }

  const requestedWsId = sess.active_workspace_id
    ? String(sess.active_workspace_id)
    : null;
  const activeWs =
    (requestedWsId && workspaces.find((w) => w.id === requestedWsId)) ||
    workspaces[0];

  if (activeWs && activeWs.id !== requestedWsId) {
    await db.execute(
      "UPDATE auth_sessions SET active_workspace_id = ? WHERE id = ?",
      activeWs.id,
      sessionId
    );
  }

  return {
    sessionId,
    user,
    workspace: activeWs,
    workspaces,
    role: (activeWs.role ?? "researcher") as SessionContext["role"],
  };
}

/**
 * Per-request memoized session lookup so nested Server Components & layouts
 * share a single database round-trip.
 */
export const getAuthSession = cache(loadAuthSessionUncached);

export async function switchActiveWorkspace(params: {
  sessionId: string;
  userId: string;
  workspaceId: string;
}): Promise<SessionContext> {
  const db = await getDb();
  const membership = await db.queryOne<{ id: string }>(
    "SELECT id FROM workspace_members WHERE workspace_id = ? AND user_id = ?",
    params.workspaceId,
    params.userId
  );
  if (!membership) {
    throw new Error("You do not have access to this workspace.");
  }

  await db.execute(
    "UPDATE auth_sessions SET active_workspace_id = ? WHERE id = ?",
    params.workspaceId,
    params.sessionId
  );

  const updated = await loadAuthSessionUncached();
  if (!updated) throw new Error("Session not found.");
  return updated;
}

export async function createWorkspaceForUser(params: {
  sessionId: string;
  userId: string;
  name: string;
  description?: string;
  isPublic?: boolean;
  slug?: string;
}): Promise<{ workspace: Workspace; workspaces: Workspace[] }> {
  const db = await getDb();
  const wsId = newId();
  const ts = nowIso();
  const cleanName = params.name.trim();
  const slug = await generateUniqueWorkspaceSlug(db, params.slug?.trim() || cleanName);
  const isPublic = params.isPublic !== false ? 1 : 0;

  await db.batch([
    {
      sql: `INSERT INTO workspaces (id, name, slug, description, is_public, owner_id, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        wsId,
        cleanName,
        slug,
        params.description?.trim() ?? "",
        isPublic,
        params.userId,
        ts,
        ts,
      ],
    },
    {
      sql: `INSERT INTO workspace_members (id, workspace_id, user_id, role, created_at)
            VALUES (?, ?, ?, 'owner', ?)`,
      params: [newId(), wsId, params.userId, ts],
    },
    {
      sql: "UPDATE auth_sessions SET active_workspace_id = ? WHERE id = ?",
      params: [wsId, params.sessionId],
    },
  ]);

  await logAudit({
    workspaceId: wsId,
    userId: params.userId,
    action: "workspace.created",
    entityType: "workspace",
    entityId: wsId,
    metadata: { name: cleanName, slug, is_public: Boolean(isPublic) },
  });

  const workspaces = await listUserWorkspaces(db, params.userId);
  const created = workspaces.find((w) => w.id === wsId)!;
  return { workspace: created, workspaces };
}

export async function signUpUser(params: {
  email: string;
  password: string;
  name: string;
  workspaceName?: string;
  affiliation?: string;
}): Promise<{ user: User; workspace: Workspace; workspaces: Workspace[] }> {
  const db = await getDb();
  const email = params.email.trim().toLowerCase();

  const existing = await db.queryOne<{ id: string }>(
    "SELECT id FROM users WHERE email = ?",
    email
  );
  if (existing) {
    throw new Error("An account with this email already exists.");
  }

  const ts = nowIso();
  const userId = newId();
  const wsId = newId();
  const hash = bcrypt.hashSync(params.password, 10);
  const cleanName = params.name.trim();
  const handle = await generateUniqueHandle(db, cleanName);
  const wsName = params.workspaceName?.trim() || `${cleanName}'s Workspace`;
  const wsSlug = await generateUniqueWorkspaceSlug(db, wsName);

  await db.batch([
    {
      sql: `INSERT INTO users (id, email, password_hash, name, handle, affiliation, bio, research_interests, is_public, onboarding_completed, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, '', '', 1, 0, ?, ?)`,
      params: [
        userId,
        email,
        hash,
        cleanName,
        handle,
        params.affiliation?.trim() ?? "",
        ts,
        ts,
      ],
    },
    {
      sql: `INSERT INTO workspaces (id, name, slug, description, is_public, owner_id, created_at, updated_at)
            VALUES (?, ?, ?, '', 1, ?, ?, ?)`,
      params: [wsId, wsName, wsSlug, userId, ts, ts],
    },
    {
      sql: `INSERT INTO workspace_members (id, workspace_id, user_id, role, created_at)
            VALUES (?, ?, ?, 'owner', ?)`,
      params: [newId(), wsId, userId, ts],
    },
  ]);

  await logAudit({
    workspaceId: wsId,
    userId,
    action: "workspace.created",
    entityType: "workspace",
    entityId: wsId,
    metadata: { name: wsName, slug: wsSlug },
  });

  await createSessionForUser(userId, wsId);

  const uRow = (await db.queryOne("SELECT * FROM users WHERE id = ?", userId))!;
  const workspaces = await listUserWorkspaces(db, userId);
  return {
    user: mapUser(uRow, handle),
    workspace: workspaces[0],
    workspaces,
  };
}

export async function signInUser(
  emailInput: string,
  password: string
): Promise<SessionContext> {
  const db = await getDb();
  const email = emailInput.trim().toLowerCase();
  const row = await db.queryOne("SELECT * FROM users WHERE email = ?", email);
  if (!row) {
    throw new Error("Invalid email or password.");
  }
  const storedHash = String(row.password_hash ?? "");
  if (storedHash.startsWith("oauth:")) {
    throw new Error(
      "This account was created with Google. Use 'Continue with Google' or reset your password."
    );
  }
  const ok = bcrypt.compareSync(password, storedHash);
  if (!ok) {
    throw new Error("Invalid email or password.");
  }

  await createSessionForUser(String(row.id));
  const session = await loadAuthSessionUncached();
  if (!session) throw new Error("Failed to establish session.");
  return session;
}

export async function isGoogleOAuthConfigured(): Promise<boolean> {
  const [clientId, clientSecret] = await Promise.all([
    getEnvVar("GOOGLE_CLIENT_ID"),
    getEnvVar("GOOGLE_CLIENT_SECRET"),
  ]);
  return Boolean(clientId && clientSecret);
}

/**
 * Signs in or registers a user authenticated via verified Google OpenID Connect profile.
 * - Matches existing user by immutable `google_sub` first.
 * - Safely links to an existing account with the same verified email (preserving all workspaces/projects).
 * - Otherwise creates a new researcher account + initial workspace and establishes a standard `ccr_session`.
 */
export async function signInWithGoogle(profile: {
  sub: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
}): Promise<{ session: SessionContext; isNewUser: boolean }> {
  const db = await getDb();
  const email = profile.email.trim().toLowerCase();
  const sub = profile.sub.trim();
  const cleanName = profile.name.trim() || email.split("@")[0] || "Researcher";
  const avatarUrl = profile.avatarUrl?.trim() || null;
  const ts = nowIso();

  // 1. Lookup by Google immutable subject ID or verified email
  let existing = await db.queryOne(
    "SELECT * FROM users WHERE google_sub = ?",
    sub
  );
  if (!existing) {
    existing = await db.queryOne("SELECT * FROM users WHERE email = ?", email);
  }

  let userId: string;
  let isNewUser = false;

  if (existing) {
    userId = String(existing.id);
    const needsSubLink = !existing.google_sub;
    const needsAvatar = !existing.avatar_url && Boolean(avatarUrl);
    if (needsSubLink || needsAvatar) {
      await db.execute(
        `UPDATE users
         SET google_sub = COALESCE(google_sub, ?),
             avatar_url = COALESCE(avatar_url, ?),
             updated_at = ?
         WHERE id = ?`,
        sub,
        avatarUrl,
        ts,
        userId
      );
    }
    await createSessionForUser(userId);
  } else {
    isNewUser = true;
    userId = newId();
    const wsId = newId();
    // Non-bcrypt sentinel prevents accidental password login until the user explicitly sets a password
    const oauthPasswordSentinel = `oauth:google:${crypto.randomBytes(24).toString("hex")}`;
    const handle = await generateUniqueHandle(db, cleanName);
    const wsName = `${cleanName}'s Workspace`;
    const wsSlug = await generateUniqueWorkspaceSlug(db, wsName);

    await db.batch([
      {
        sql: `INSERT INTO users (id, email, password_hash, google_sub, name, handle, avatar_url, affiliation, bio, research_interests, is_public, onboarding_completed, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, '', '', '', 1, 0, ?, ?)`,
        params: [
          userId,
          email,
          oauthPasswordSentinel,
          sub,
          cleanName,
          handle,
          avatarUrl,
          ts,
          ts,
        ],
      },
      {
        sql: `INSERT INTO workspaces (id, name, slug, description, is_public, owner_id, created_at, updated_at)
              VALUES (?, ?, ?, '', 1, ?, ?, ?)`,
        params: [wsId, wsName, wsSlug, userId, ts, ts],
      },
      {
        sql: `INSERT INTO workspace_members (id, workspace_id, user_id, role, created_at)
              VALUES (?, ?, ?, 'owner', ?)`,
        params: [newId(), wsId, userId, ts],
      },
    ]);

    await logAudit({
      workspaceId: wsId,
      userId,
      action: "auth.google_signup",
      entityType: "user",
      entityId: userId,
      metadata: { workspace_slug: wsSlug },
    });

    await createSessionForUser(userId, wsId);
  }

  const session = await loadAuthSessionUncached();
  if (!session) throw new Error("Failed to establish Google sign-in session.");

  if (!isNewUser) {
    await logAudit({
      workspaceId: session.workspace.id,
      userId,
      action: "auth.google_signin",
      entityType: "user",
      entityId: userId,
    });
  }

  return { session, isNewUser };
}
