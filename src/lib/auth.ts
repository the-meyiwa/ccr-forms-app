import crypto from "node:crypto";
import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { getDb, newId, nowIso, logAudit } from "@/lib/db/sqlite";
import { ensureSeeded, DEMO_USER_EMAIL } from "@/lib/db/seed";
import { slugify } from "@/lib/utils";
import type { User, Workspace } from "@/types/domain";

export const SESSION_COOKIE_NAME = "ccr_session";
const SESSION_TTL_DAYS = 14;

export interface SessionContext {
  user: User;
  workspace: Workspace;
  role: "owner" | "admin" | "researcher" | "viewer";
}

function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function mapUser(row: Record<string, unknown>): User {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    avatar_url: row.avatar_url ? String(row.avatar_url) : null,
    intended_use: row.intended_use ? String(row.intended_use) : null,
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
    owner_id: String(row.owner_id),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export async function createSessionForUser(userId: string): Promise<string> {
  const db = await getDb();
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(
    Date.now() + SESSION_TTL_DAYS * 86_400_000
  ).toISOString();

  await db.execute(
    `INSERT INTO auth_sessions (id, user_id, token_hash, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    newId(),
    userId,
    tokenHash,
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

export async function getAuthSession(): Promise<SessionContext | null> {
  await ensureSeeded();
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const db = await getDb();
  const sess = await db.queryOne(
    `SELECT s.user_id, s.expires_at, u.*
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

  const user = mapUser(sess);
  const wsRow = await db.queryOne(
    `SELECT w.*, wm.role
     FROM workspaces w
     JOIN workspace_members wm ON wm.workspace_id = w.id
     WHERE wm.user_id = ?
     ORDER BY wm.created_at ASC
     LIMIT 1`,
    user.id
  );

  if (!wsRow) {
    const wsId = newId();
    const ts = nowIso();
    const slug = `${slugify(user.name) || "workspace"}-${wsId.slice(0, 6)}`;
    await db.batch([
      {
        sql: `INSERT INTO workspaces (id, name, slug, owner_id, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?)`,
        params: [wsId, `${user.name}'s Workspace`, slug, user.id, ts, ts],
      },
      {
        sql: `INSERT INTO workspace_members (id, workspace_id, user_id, role, created_at)
              VALUES (?, ?, ?, 'owner', ?)`,
        params: [newId(), wsId, user.id, ts],
      },
    ]);
    return {
      user,
      workspace: {
        id: wsId,
        name: `${user.name}'s Workspace`,
        slug,
        owner_id: user.id,
        created_at: ts,
        updated_at: ts,
      },
      role: "owner",
    };
  }

  return {
    user,
    workspace: mapWorkspace(wsRow),
    role: wsRow.role as SessionContext["role"],
  };
}

export async function signUpUser(params: {
  email: string;
  password: string;
  name: string;
  workspaceName?: string;
}): Promise<{ user: User; workspace: Workspace }> {
  await ensureSeeded();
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
  const hash = bcrypt.hashSync(params.password, 8);
  const wsName =
    params.workspaceName?.trim() || `${params.name.trim()}'s Workspace`;
  const wsSlug = `${slugify(wsName) || "workspace"}-${wsId.slice(0, 6)}`;

  await db.batch([
    {
      sql: `INSERT INTO users (id, email, password_hash, name, onboarding_completed, created_at, updated_at)
            VALUES (?, ?, ?, ?, 0, ?, ?)`,
      params: [userId, email, hash, params.name.trim(), ts, ts],
    },
    {
      sql: `INSERT INTO workspaces (id, name, slug, owner_id, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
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
    metadata: { name: wsName },
  });

  await createSessionForUser(userId);

  const uRow = (await db.queryOne("SELECT * FROM users WHERE id = ?", userId))!;
  const wRow = (await db.queryOne("SELECT * FROM workspaces WHERE id = ?", wsId))!;
  return { user: mapUser(uRow), workspace: mapWorkspace(wRow) };
}

export async function signInUser(
  emailInput: string,
  password: string
): Promise<SessionContext> {
  await ensureSeeded();
  const db = await getDb();
  const email = emailInput.trim().toLowerCase();
  const row = await db.queryOne("SELECT * FROM users WHERE email = ?", email);
  if (!row) {
    throw new Error("Invalid email or password.");
  }
  const ok = bcrypt.compareSync(password, String(row.password_hash));
  if (!ok) {
    throw new Error("Invalid email or password.");
  }

  await createSessionForUser(String(row.id));
  const session = await getAuthSession();
  if (!session) throw new Error("Failed to establish session.");
  return session;
}

export async function signInDemoUser(): Promise<SessionContext> {
  await ensureSeeded();
  const db = await getDb();
  const row = await db.queryOne<{ id: string }>(
    "SELECT id FROM users WHERE email = ?",
    DEMO_USER_EMAIL
  );
  if (!row) throw new Error("Demo user unavailable.");
  await createSessionForUser(row.id);
  const session = await getAuthSession();
  if (!session) throw new Error("Failed to start demo session.");
  return session;
}
