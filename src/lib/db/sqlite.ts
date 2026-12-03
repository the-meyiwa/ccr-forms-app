import crypto from "node:crypto";
import { getCloudflareEnv, type D1DatabaseLike } from "@/lib/cloudflare-env";
import { INITIAL_SCHEMA_STATEMENTS, SCHEMA_UPGRADE_STATEMENTS } from "./schema-sql";

export type SqlParam = string | number | null;

export interface DbClient {
  driver: "d1" | "sqlite";
  queryOne<T = Record<string, unknown>>(
    sql: string,
    ...params: SqlParam[]
  ): Promise<T | undefined>;
  queryAll<T = Record<string, unknown>>(
    sql: string,
    ...params: SqlParam[]
  ): Promise<T[]>;
  execute(sql: string, ...params: SqlParam[]): Promise<void>;
  batch(statements: Array<{ sql: string; params?: SqlParam[] }>): Promise<void>;
}

declare global {
  var __ccrLocalSqliteDb: {
    exec(sql: string): void;
    prepare(sql: string): {
      get(...params: SqlParam[]): Record<string, unknown> | undefined;
      all(...params: SqlParam[]): Array<Record<string, unknown>>;
      run(...params: SqlParam[]): unknown;
    };
  } | undefined;
  var __ccrD1Migrated: boolean | undefined;
  var __ccrD1MigratePromise: Promise<void> | undefined;
  var __ccrDbSeeded: boolean | undefined;
}

export function newId(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

function createD1Adapter(d1: D1DatabaseLike): DbClient {
  return {
    driver: "d1",
    async queryOne<T = Record<string, unknown>>(sql: string, ...params: SqlParam[]) {
      const stmt = params.length > 0 ? d1.prepare(sql).bind(...params) : d1.prepare(sql);
      const row = await stmt.first<T>();
      return row ?? undefined;
    },
    async queryAll<T = Record<string, unknown>>(sql: string, ...params: SqlParam[]) {
      const stmt = params.length > 0 ? d1.prepare(sql).bind(...params) : d1.prepare(sql);
      const res = await stmt.all<T>();
      return res.results ?? [];
    },
    async execute(sql: string, ...params: SqlParam[]) {
      const stmt = params.length > 0 ? d1.prepare(sql).bind(...params) : d1.prepare(sql);
      await stmt.run();
    },
    async batch(statements: Array<{ sql: string; params?: SqlParam[] }>) {
      if (statements.length === 0) return;
      const prepared = statements.map((s) =>
        s.params && s.params.length > 0
          ? d1.prepare(s.sql).bind(...s.params)
          : d1.prepare(s.sql)
      );
      await d1.batch(prepared);
    },
  };
}

async function getLocalSqliteAdapter(): Promise<DbClient> {
  if (!globalThis.__ccrLocalSqliteDb) {
    // Dynamic imports keep node:fs / node:sqlite out of Cloudflare Workers edge bundles
    const fsMod = await import(/* webpackIgnore: true */ /* @vite-ignore */ ["node", "fs"].join(":"));
    const pathMod = await import(/* webpackIgnore: true */ /* @vite-ignore */ ["node", "path"].join(":"));
    const sqliteMod = await import(/* webpackIgnore: true */ /* @vite-ignore */ ["node", "sqlite"].join(":"));

    const dbDir = pathMod.join(process.cwd(), "data");
    if (!fsMod.existsSync(dbDir)) {
      fsMod.mkdirSync(dbDir, { recursive: true });
    }
    const dbPath = pathMod.join(dbDir, "ccr-forms.db");
    const db = new sqliteMod.DatabaseSync(dbPath);
    db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    for (const stmt of INITIAL_SCHEMA_STATEMENTS) {
      db.exec(stmt);
    }
    for (const upgrade of SCHEMA_UPGRADE_STATEMENTS) {
      try {
        db.exec(upgrade);
      } catch {
        // Column or index already exists on upgraded databases
      }
    }
    globalThis.__ccrLocalSqliteDb = db;
  }

  const db = globalThis.__ccrLocalSqliteDb!;
  return {
    driver: "sqlite",
    async queryOne<T = Record<string, unknown>>(sql: string, ...params: SqlParam[]) {
      return db.prepare(sql).get(...params) as T | undefined;
    },
    async queryAll<T = Record<string, unknown>>(sql: string, ...params: SqlParam[]) {
      return db.prepare(sql).all(...params) as T[];
    },
    async execute(sql: string, ...params: SqlParam[]) {
      db.prepare(sql).run(...params);
    },
    async batch(statements: Array<{ sql: string; params?: SqlParam[] }>) {
      if (statements.length === 0) return;
      db.exec("BEGIN");
      try {
        for (const s of statements) {
          db.prepare(s.sql).run(...(s.params ?? []));
        }
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };
}

export async function getDb(): Promise<DbClient> {
  const cfEnv = await getCloudflareEnv();
  if (cfEnv?.DB) {
    const adapter = createD1Adapter(cfEnv.DB);
    if (!globalThis.__ccrD1Migrated) {
      if (!globalThis.__ccrD1MigratePromise) {
        globalThis.__ccrD1MigratePromise = (async () => {
          // Fast single-query readiness probe avoids ~50 DDL statements & failing ALTERs on every Worker cold start
          const probe = await adapter.queryOne<{
            has_tables: number;
            has_upgrades: number;
          }>(
            `SELECT
              (SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='uploaded_files') as has_tables,
              (SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name='idx_workspaces_public') as has_upgrades`
          );

          if (!probe || Number(probe.has_tables) === 0) {
            await adapter.batch(INITIAL_SCHEMA_STATEMENTS.map((sql) => ({ sql })));
          }
          if (!probe || Number(probe.has_upgrades) === 0) {
            for (const upgrade of SCHEMA_UPGRADE_STATEMENTS) {
              try {
                await adapter.execute(upgrade);
              } catch {
                // Column or index already exists
              }
            }
          }
          globalThis.__ccrD1Migrated = true;
        })().finally(() => {
          globalThis.__ccrD1MigratePromise = undefined;
        });
      }
      await globalThis.__ccrD1MigratePromise;
    }
    return adapter;
  }
  return getLocalSqliteAdapter();
}

export async function logAudit(params: {
  workspaceId: string;
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO audit_logs (id, workspace_id, user_id, action, entity_type, entity_id, metadata_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    newId(),
    params.workspaceId,
    params.userId ?? null,
    params.action,
    params.entityType,
    params.entityId ?? null,
    JSON.stringify(params.metadata ?? {}),
    nowIso()
  );
}
