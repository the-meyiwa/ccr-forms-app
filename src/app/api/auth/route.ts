import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getAuthSession,
  signInUser,
  signUpUser,
  clearSession,
  signInDemoUser,
} from "@/lib/auth";
import { getDb, newId, nowIso, logAudit } from "@/lib/db/sqlite";
import { ensureSeeded } from "@/lib/db/seed";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";

export async function GET() {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ authenticated: false, user: null, workspace: null });
  }
  return NextResponse.json({
    authenticated: true,
    user: session.user,
    workspace: session.workspace,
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
    name: z.string().min(2),
    email: z.string().email(),
    password: z.string().min(6),
    workspaceName: z.string().optional(),
  }),
  z.object({
    action: z.literal("demo"),
  }),
  z.object({
    action: z.literal("signout"),
  }),
  z.object({
    action: z.literal("onboarding"),
    name: z.string().min(2),
    workspaceName: z.string().min(2),
    intendedUse: z.string().optional(),
  }),
  z.object({
    action: z.literal("request_reset"),
    email: z.string().email(),
  }),
  z.object({
    action: z.literal("confirm_reset"),
    token: z.string().min(6),
    newPassword: z.string().min(6),
  }),
  z.object({
    action: z.literal("update_profile"),
    name: z.string().min(2),
    intendedUse: z.string().optional(),
    workspaceName: z.string().min(2).optional(),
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
      const session = await signInUser(data.email, data.password);
      return NextResponse.json({ ok: true, ...session });
    }

    if (data.action === "signup") {
      const result = await signUpUser({
        email: data.email,
        password: data.password,
        name: data.name,
        workspaceName: data.workspaceName,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    if (data.action === "demo") {
      const session = await signInDemoUser();
      return NextResponse.json({ ok: true, ...session });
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
      await db.batch([
        {
          sql: `UPDATE users SET name = ?, intended_use = ?, onboarding_completed = 1, updated_at = ? WHERE id = ?`,
          params: [
            data.name.trim(),
            data.intendedUse?.trim() ?? null,
            ts,
            session.user.id,
          ],
        },
        {
          sql: `UPDATE workspaces SET name = ?, updated_at = ? WHERE id = ?`,
          params: [data.workspaceName.trim(), ts, session.workspace.id],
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
      await ensureSeeded();
      const db = await getDb();
      const user = await db.queryOne<{ id: string }>(
        "SELECT id FROM users WHERE email = ?",
        data.email.trim().toLowerCase()
      );

      if (!user) {
        return NextResponse.json({
          ok: true,
          message:
            "If an account exists for that email, a reset token has been generated.",
        });
      }

      const token = `CCR-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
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
        message: "Password reset code generated (prototype local delivery).",
        devResetToken: token,
      });
    }

    if (data.action === "confirm_reset") {
      await ensureSeeded();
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

      const hash = bcrypt.hashSync(data.newPassword, 8);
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
      await db.execute(
        `UPDATE users SET name = ?, intended_use = ?, updated_at = ? WHERE id = ?`,
        data.name.trim(),
        data.intendedUse?.trim() ?? null,
        ts,
        session.user.id
      );
      if (data.workspaceName) {
        await db.execute(
          `UPDATE workspaces SET name = ?, updated_at = ? WHERE id = ?`,
          data.workspaceName.trim(),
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
