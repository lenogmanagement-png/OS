import { Router, type IRouter } from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import { eq } from "drizzle-orm";
import {
  db,
  manpowerOvertimeRequestsTable,
  manpowerOvertimeAttachmentsTable,
} from "@workspace/db";
import { requireManpowerAuth } from "../middlewares/manpowerAuth";
import { MULTER_UTF8_FILENAMES, sendStoredFile } from "../lib/stored-files";

const UPLOADS_DIR = path.join(
  process.cwd(),
  "artifacts",
  "api-server",
  "uploads-overtime",
);
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
  },
});

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const upload = multer({
  storage,
  ...MULTER_UTF8_FILENAMES,
  limits: { fileSize: MAX_FILE_SIZE } });

function handleUpload(req: any, res: any, next: any) {
  upload.array("files")(req, res, (err: any) => {
    if (err) {
      if (err.code === "LIMIT_FILE_SIZE") {
        res.status(400).json({ error: "Each file must be 10MB or smaller" });
        return;
      }
      res.status(400).json({ error: err.message || "Upload failed" });
      return;
    }
    next();
  });
}

const router: IRouter = Router();

router.use("/manpower/overtime-requests/:id/attachments", requireManpowerAuth);
router.use("/manpower/overtime-attachments", requireManpowerAuth);

async function loadOwnedRequest(id: number, manpowerUserId: number) {
  const [row] = await db
    .select()
    .from(manpowerOvertimeRequestsTable)
    .where(eq(manpowerOvertimeRequestsTable.id, id));
  if (!row || row.manpowerUserId !== manpowerUserId) return null;
  return row;
}

router.get(
  "/manpower/overtime-requests/:id/attachments",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const otRequest = await loadOwnedRequest(id, req.manpowerUser!.id);
    if (!otRequest) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const rows = await db
      .select()
      .from(manpowerOvertimeAttachmentsTable)
      .where(eq(manpowerOvertimeAttachmentsTable.overtimeRequestId, id))
      .orderBy(manpowerOvertimeAttachmentsTable.createdAt);
    res.json(rows);
  },
);

router.post(
  "/manpower/overtime-requests/:id/attachments",
  handleUpload,
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const otRequest = await loadOwnedRequest(id, req.manpowerUser!.id);
    if (!otRequest) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const files = req.files as Express.Multer.File[];
    if (!files || files.length === 0) {
      res.status(400).json({ error: "No files uploaded" });
      return;
    }
    const inserted = await db
      .insert(manpowerOvertimeAttachmentsTable)
      .values(
        files.map((f) => ({
          overtimeRequestId: id,
          filename: f.filename,
          originalName: f.originalname,
          mimeType: f.mimetype,
          fileSize: f.size,
        })),
      )
      .returning();
    res.status(201).json(inserted);
  },
);

async function loadOwnedAttachment(
  attachmentId: number,
  manpowerUserId: number,
) {
  const [row] = await db
    .select()
    .from(manpowerOvertimeAttachmentsTable)
    .where(eq(manpowerOvertimeAttachmentsTable.id, attachmentId));
  if (!row) return null;
  const otRequest = await loadOwnedRequest(
    row.overtimeRequestId,
    manpowerUserId,
  );
  if (!otRequest) return null;
  return row;
}

router.delete(
  "/manpower/overtime-attachments/:id",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const row = await loadOwnedAttachment(id, req.manpowerUser!.id);
    if (!row) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    await db
      .delete(manpowerOvertimeAttachmentsTable)
      .where(eq(manpowerOvertimeAttachmentsTable.id, id));
    fs.unlink(path.join(UPLOADS_DIR, row.filename), () => {});
    res.json({ ok: true });
  },
);

router.get(
  "/manpower/overtime-attachments/:id/file",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const row = await loadOwnedAttachment(id, req.manpowerUser!.id);
    if (!row) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const filePath = path.join(UPLOADS_DIR, row.filename);
    sendStoredFile(res, filePath, row.originalName);
  },
);

export default router;
