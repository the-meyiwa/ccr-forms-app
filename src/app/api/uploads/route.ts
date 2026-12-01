import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getDb, newId, nowIso } from "@/lib/db/sqlite";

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

    const uploadDir = path.join(process.cwd(), "data", "uploads");
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }

    const id = newId();
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
    const storedName = `${id}-${safeName}`;
    const fullPath = path.join(uploadDir, storedName);
    const buffer = Buffer.from(await file.arrayBuffer());
    fs.writeFileSync(fullPath, buffer);

    const db = getDb();
    db.prepare(
      `INSERT INTO uploaded_files (id, project_id, original_name, stored_path, mime_type, size_bytes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      projectId,
      file.name,
      storedName,
      file.type || "application/octet-stream",
      file.size,
      nowIso()
    );

    return NextResponse.json({
      id,
      name: file.name,
      size: file.size,
      mimeType: file.type,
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
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM uploaded_files WHERE id = ?")
    .get(id) as Record<string, unknown> | undefined;
  if (!row) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }
  const fullPath = path.join(process.cwd(), "data", "uploads", String(row.stored_path));
  if (!fs.existsSync(fullPath)) {
    return NextResponse.json({ error: "Stored file missing" }, { status: 404 });
  }
  const data = fs.readFileSync(fullPath);
  return new NextResponse(data, {
    headers: {
      "Content-Type": String(row.mime_type),
      "Content-Disposition": `inline; filename="${String(row.original_name).replace(/"/g, "")}"`,
    },
  });
}
