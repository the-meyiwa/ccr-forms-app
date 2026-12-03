import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getAuthSession,
  isGoogleOAuthConfigured,
  signInUser,
  signUpUser,
  clearSession,
  generateUniqueHandle,
} from "@/lib/auth";
import { getDb, newId, nowIso, logAudit } from "@/lib/db/sqlite";
import { slugify } from "@/lib/utils";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";

export async function GET() {
  const [session, googleOAuthConfigured] = await Promise.all([
    getAuthSession(),
    isGoogleOAuthConfigured(),
  ]);
  if (!session) {
    return NextResponse.json({
      authenticated: false,
      googleOAuthConfigured,
      user: null,
      workspace: null,
      workspaces: [],
    });
  }
  return NextResponse.json({
    authenticated: true,
    googleOAuthConfigured,
    user: session.user,
    workspace: session.workspace,
    workspaces: session.workspaces,
    role: session.role,
  });
}

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("signin"),
    email: z.string().email(),
    password: z.string().min(1),
  }),
  z.object({
    action: z.literal("signup"),
    name: z.string().min(2).max(100),
    email: z.string().email(),
    password: z.string().min(8, "Password must be at least 8 characters."),
    workspaceName: z.string().max(100).optional(),
    affiliation: z.string().max(140).optional(),
  }),
  z.object({
    action: z.literal("signout"),
  }),
  z.object({
    action: z.literal("onboarding"),
    name: z.string().min(2).max(100),
    handle: z.string().min(2).max(40).optional(),
    affiliation: z.string().max(140).optional(),
    bio: z.string().max(500).optional(),
    researchInterests: z.string().max(300).optional(),
    isPublic: z.boolean().optional(),
    workspaceName: z.string().min(2).max(100),
    workspaceDescription: z.string().max(500).optional(),
    workspaceIsPublic: z.boolean().optional(),
    intendedUse: z.string().max(200).optional(),
  }),
  z.object({
    action: z.literal("request_reset"),
    email: z.string().email(),
  }),
  z.object({
    action: z.literal("confirm_reset"),
    token: z.string().min(6),
    newPassword: z.string().min(8, "Password must be at least 8 characters."),
  }),
  z.object({
    action: z.literal("update_profile"),
    name: z.string().min(2).max(100),
    handle: z.string().min(2).max(40).optional(),
    affiliation: z.string().max(140).optional(),
    bio: z.string().max(500).optional(),
    researchInterests: z.string().max(300).optional(),
    isPublic: z.boolean().optional(),
    intendedUse: z.string().max(200).optional(),
    workspaceName: z.string().min(2).max(100).optional(),
    workspaceDescription: z.string().max(500).optional(),
    workspaceIsPublic: z.boolean().optional(),
  }),
]);

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 }
      );
    }

    const data = parsed.data;

    if (data.action === "signin") {
      try {
        const session = await signInUser(data.email, data.password);
        return NextResponse.json({ ok: true, ...session });
      } catch (err) {
        return NextResponse.json(
          { error: err instanceof Error ? err.message : "Invalid email or password." },
          { status: 401 }
        );
      }
    }

    if (data.action === "signup") {
      const result = await signUpUser({
        email: data.email,
        password: data.password,
        name: data.name,
        workspaceName: data.workspaceName,
        affiliation: data.affiliation,
      });
      return NextResponse.json({ ok: true, ...result }, { status: 201 });
    }

    if (data.action === "signout") {
      await clearSession();
      return NextResponse.json({ ok: true });
    }

    if (data.action === "onboarding") {
      const session = await getAuthSession();
      if (!session) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      const db = await getDb();
      const ts = nowIso();

      let nextHandle = session.user.handle;
      if (data.handle) {
        const cleaned = slugify(data.handle);
        if (cleaned.length < 2) {
          return NextResponse.json(
            { error: "Handle must contain at least 2 letters or numbers." },
            { status: 400 }
          );
        }
        const conflict = await db.queryOne<{ id: string }>(
          "SELECT id FROM users WHERE handle = ? AND id != ?",
          cleaned,
          session.user.id
        );
        if (conflict) {
          return NextResponse.json(
            { error: `The handle @${cleaned} is already taken.` },
            { status: 409 }
          );
        }
        nextHandle = cleaned;
      } else if (!nextHandle) {
        nextHandle = await generateUniqueHandle(db, data.name, session.user.id);
      }

      await db.batch([
        {
          sql: `UPDATE users
                SET name = ?, handle = ?, affiliation = ?, bio = ?, research_interests = ?,
                    intended_use = ?, is_public = ?, onboarding_completed = 1, updated_at = ?
                WHERE id = ?`,
          params: [
            data.name.trim(),
            nextHandle,
            data.affiliation?.trim() ?? session.user.affiliation,
            data.bio?.trim() ?? session.user.bio,
            data.researchInterests?.trim() ?? session.user.research_interests,
            data.intendedUse?.trim() ?? null,
            data.isPublic === undefined ? (session.user.is_public ? 1 : 0) : data.isPublic ? 1 : 0,
            ts,
            session.user.id,
          ],
        },
        {
          sql: `UPDATE workspaces
                SET name = ?, description = ?, is_public = ?, updated_at = ?
                WHERE id = ?`,
          params: [
            data.workspaceName.trim(),
            data.workspaceDescription?.trim() ?? session.workspace.description,
            data.workspaceIsPublic === undefined
              ? session.workspace.is_public
                ? 1
                : 0
              : data.workspaceIsPublic
              ? 1
              : 0,
            ts,
            session.workspace.id,
          ],
        },
      ]);

      await logAudit({
        workspaceId: session.workspace.id,
        userId: session.user.id,
        action: "onboarding.completed",
        entityType: "user",
        entityId: session.user.id,
      });

      const updated = await getAuthSession();
      return NextResponse.json({ ok: true, ...updated });
    }

    if (data.action === "request_reset") {
      const db = await getDb();
      const user = await db.queryOne<{ id: string }>(
        "SELECT id FROM users WHERE email = ?",
        data.email.trim().toLowerCase()
      );

      if (!user) {
        return NextResponse.json({
          ok: true,
          message:
            "If an account exists for that email, a password reset code has been generated.",
        });
      }

      const token = `CCR-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
      const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
      await db.execute(
        `INSERT INTO password_resets (id, user_id, token, expires_at, created_at) VALUES (?, ?, ?, ?, ?)`,
        newId(),
        user.id,
        token,
        expiresAt,
        nowIso()
      );

      return NextResponse.json({
        ok: true,
        message:
          "If an account exists for that email, a password reset code has been generated.",
        ...(process.env.NODE_ENV !== "production" ? { devResetToken: token } : {}),
      });
    }

    if (data.action === "confirm_reset") {
      const db = await getDb();
      const row = await db.queryOne(
        `SELECT * FROM password_resets WHERE token = ? AND used_at IS NULL`,
        data.token.trim()
      );

      if (!row || new Date(String(row.expires_at)).getTime() < Date.now()) {
        return NextResponse.json(
          { error: "Invalid or expired reset code." },
          { status: 400 }
        );
      }

      const hash = bcrypt.hashSync(data.newPassword, 10);
      const ts = nowIso();
      await db.batch([
        {
          sql: "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
          params: [hash, ts, String(row.user_id)],
        },
        {
          sql: "UPDATE password_resets SET used_at = ? WHERE id = ?",
          params: [ts, String(row.id)],
        },
      ]);

      return NextResponse.json({
        ok: true,
        message: "Password updated. You can now sign in.",
      });
    }

    if (data.action === "update_profile") {
      const session = await getAuthSession();
      if (!session) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      const db = await getDb();
      const ts = nowIso();

      let nextHandle = session.user.handle;
      if (data.handle !== undefined) {
        const cleaned = slugify(data.handle);
        if (cleaned.length < 2) {
          return NextResponse.json(
            { error: "Handle must contain at least 2 letters or numbers." },
            { status: 400 }
          );
        }
        const conflict = await db.queryOne<{ id: string }>(
          "SELECT id FROM users WHERE handle = ? AND id != ?",
          cleaned,
          session.user.id
        );
        if (conflict) {
          return NextResponse.json(
            { error: `The handle @${cleaned} is already taken.` },
            { status: 409 }
          );
        }
        nextHandle = cleaned;
      }

      await db.execute(
        `UPDATE users
         SET name = ?, handle = ?, affiliation = ?, bio = ?, research_interests = ?,
             intended_use = ?, is_public = ?, updated_at = ?
         WHERE id = ?`,
        data.name.trim(),
        nextHandle,
        data.affiliation !== undefined ? data.affiliation.trim() : session.user.affiliation,
        data.bio !== undefined ? data.bio.trim() : session.user.bio,
        data.researchInterests !== undefined
          ? data.researchInterests.trim()
          : session.user.research_interests,
        data.intendedUse !== undefined ? data.intendedUse.trim() || null : session.user.intended_use,
        data.isPublic === undefined ? (session.user.is_public ? 1 : 0) : data.isPublic ? 1 : 0,
        ts,
        session.user.id
      );

      if (
        (session.role === "owner" || session.role === "admin") &&
        (data.workspaceName !== undefined ||
          data.workspaceDescription !== undefined ||
          data.workspaceIsPublic !== undefined)
      ) {
        await db.execute(
          `UPDATE workspaces SET name = ?, description = ?, is_public = ?, updated_at = ? WHERE id = ?`,
          data.workspaceName?.trim() || session.workspace.name,
          data.workspaceDescription !== undefined
            ? data.workspaceDescription.trim()
            : session.workspace.description,
          data.workspaceIsPublic === undefined
            ? session.workspace.is_public
              ? 1
              : 0
            : data.workspaceIsPublic
            ? 1
            : 0,
          ts,
          session.workspace.id
        );
      }

      await logAudit({
        workspaceId: session.workspace.id,
        userId: session.user.id,
        action: "profile.updated",
        entityType: "user",
        entityId: session.user.id,
      });

      const updated = await getAuthSession();
      return NextResponse.json({ ok: true, ...updated });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Authentication error";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
