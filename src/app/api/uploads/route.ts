import { NextResponse } from "next/server";
import { getDb, newId, nowIso } from "@/lib/db/sqlite";
import { getCloudflareEnv } from "@/lib/cloudflare-env";

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10MB
const ALLOWED_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

export async function POST(req: Request) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const projectId = formData.get("projectId")?.toString() ?? null;

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
    }
    if (file.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: "File exceeds 10 MB size limit." },
        { status: 400 }
      );
    }
    if (file.type && !ALLOWED_MIMES.has(file.type)) {
      return NextResponse.json(
        { error: `Unsupported file type: ${file.type}` },
        { status: 400 }
      );
    }

    const id = newId();
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
    const storedKey = `${id}-${safeName}`;
    const bytes = await file.arrayBuffer();
    const mimeType = file.type || "application/octet-stream";

    const cfEnv = await getCloudflareEnv();
    if (cfEnv?.UPLOADS) {
      // Cloudflare R2 bucket storage
      await cfEnv.UPLOADS.put(storedKey, bytes, {
        httpMetadata: { contentType: mimeType },
      });
    } else {
      // Local Node.js disk storage fallback
      const fsMod = await import(/* webpackIgnore: true */ /* @vite-ignore */ ["node", "fs"].join(":"));
      const pathMod = await import(/* webpackIgnore: true */ /* @vite-ignore */ ["node", "path"].join(":"));
      const uploadDir = pathMod.join(process.cwd(), "data", "uploads");
      if (!fsMod.existsSync(uploadDir)) {
        fsMod.mkdirSync(uploadDir, { recursive: true });
      }
      fsMod.writeFileSync(pathMod.join(uploadDir, storedKey), Buffer.from(bytes));
    }

    const db = await getDb();
    await db.execute(
      `INSERT INTO uploaded_files (id, project_id, original_name, stored_path, mime_type, size_bytes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      projectId,
      file.name,
      storedKey,
      mimeType,
      file.size,
      nowIso()
    );

    return NextResponse.json({
      id,
      name: file.name,
      size: file.size,
      mimeType,
      storage: cfEnv?.UPLOADS ? "r2" : "local",
      url: `/api/uploads?id=${id}`,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Upload failed" },
      { status: 500 }
    );
  }
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing file id" }, { status: 400 });
  }
  const db = await getDb();
  const row = await db.queryOne("SELECT * FROM uploaded_files WHERE id = ?", id);
  if (!row) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

  const storedKey = String(row.stored_path);
  const mimeType = String(row.mime_type);
  const originalName = String(row.original_name).replace(/"/g, "");

  const cfEnv = await getCloudflareEnv();
  if (cfEnv?.UPLOADS) {
    const obj = await cfEnv.UPLOADS.get(storedKey);
    if (!obj) {
      return NextResponse.json({ error: "Stored object missing in R2" }, { status: 404 });
    }
    const buf = await obj.arrayBuffer();
    return new NextResponse(buf, {
      headers: {
        "Content-Type": obj.httpMetadata?.contentType || mimeType,
        "Content-Disposition": `inline; filename="${originalName}"`,
      },
    });
  }

  const fsMod = await import(/* webpackIgnore: true */ /* @vite-ignore */ ["node", "fs"].join(":"));
  const pathMod = await import(/* webpackIgnore: true */ /* @vite-ignore */ ["node", "path"].join(":"));
  const fullPath = pathMod.join(process.cwd(), "data", "uploads", storedKey);
  if (!fsMod.existsSync(fullPath)) {
    return NextResponse.json({ error: "Stored file missing" }, { status: 404 });
  }
  const data = fsMod.readFileSync(fullPath);
  return new NextResponse(data, {
    headers: {
      "Content-Type": mimeType,
      "Content-Disposition": `inline; filename="${originalName}"`,
    },
  });
}
