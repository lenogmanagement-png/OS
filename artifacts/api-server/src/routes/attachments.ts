import { Router, type IRouter } from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import { db, attachmentsTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { MULTER_UTF8_FILENAMES, sendStoredFile } from "../lib/stored-files";

const UPLOADS_DIR = path.join(process.cwd(), "artifacts", "api-server", "uploads");
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
  },
});

const upload = multer({
  storage,
  ...MULTER_UTF8_FILENAMES,
  limits: { fileSize: 20 * 1024 * 1024 } });

const router: IRouter = Router();

router.get("/contracts/:id/attachments", async (req, res): Promise<void> => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const contractId = parseInt(rawId);
  if (isNaN(contractId)) { res.status(400).json({ error: "Invalid id" }); return; }
  const { category } = req.query;
  const conditions = [eq(attachmentsTable.contractId, contractId)];
  if (category && typeof category === "string") {
    conditions.push(eq(attachmentsTable.category, category));
  }
  const rows = await db
    .select()
    .from(attachmentsTable)
    .where(conditions.length === 1 ? conditions[0] : and(...conditions))
    .orderBy(attachmentsTable.createdAt);
  res.json(rows);
});

router.post("/contracts/:id/attachments", upload.array("files"), async (req, res): Promise<void> => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const contractId = parseInt(rawId);
  if (isNaN(contractId)) { res.status(400).json({ error: "Invalid id" }); return; }
  const files = req.files as Express.Multer.File[];
  if (!files || files.length === 0) {
    res.status(400).json({ error: "No files uploaded" });
    return;
  }
  const category = (req.body?.category as string) || "srf";
  const inserted = await db
    .insert(attachmentsTable)
    .values(files.map(f => ({
      contractId,
      filename: f.filename,
      originalName: f.originalname,
      mimeType: f.mimetype,
      fileSize: f.size,
      category,
    })))
    .returning();
  res.status(201).json(inserted);
});

router.delete("/attachments/:id", async (req, res): Promise<void> => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(rawId);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const [row] = await db
    .delete(attachmentsTable)
    .where(eq(attachmentsTable.id, id))
    .returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  fs.unlink(path.join(UPLOADS_DIR, row.filename), () => {});
  res.json({ ok: true });
});

router.get("/attachments/:id/file", async (req, res): Promise<void> => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(rawId);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const [row] = await db
    .select()
    .from(attachmentsTable)
    .where(eq(attachmentsTable.id, id));
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  const filePath = path.join(UPLOADS_DIR, row.filename);
  sendStoredFile(res, filePath, row.originalName);
});

export default router;
