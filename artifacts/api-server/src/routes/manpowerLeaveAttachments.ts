import { Router, type IRouter } from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import { eq } from "drizzle-orm";
import {
  db,
  manpowerLeaveApplicationsTable,
  manpowerLeaveAttachmentsTable,
} from "@workspace/db";
import { requireManpowerAuth } from "../middlewares/manpowerAuth";

const UPLOADS_DIR = path.join(
  process.cwd(),
  "artifacts",
  "api-server",
  "uploads-leave",
);
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
  },
});

const upload = multer({ storage, limits: { fileSize: 20 * 1024 * 1024 } });

const router: IRouter = Router();

router.use("/manpower/leave-applications/:id/attachments", requireManpowerAuth);
router.use("/manpower/leave-attachments", requireManpowerAuth);

async function loadOwnedLeaveApplication(id: number, manpowerUserId: number) {
  const [app] = await db
    .select()
    .from(manpowerLeaveApplicationsTable)
    .where(eq(manpowerLeaveApplicationsTable.id, id));
  if (!app || app.manpowerUserId !== manpowerUserId) return null;
  return app;
}

router.get(
  "/manpower/leave-applications/:id/attachments",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const app = await loadOwnedLeaveApplication(id, req.manpowerUser!.id);
    if (!app) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const rows = await db
      .select()
      .from(manpowerLeaveAttachmentsTable)
      .where(eq(manpowerLeaveAttachmentsTable.leaveApplicationId, id))
      .orderBy(manpowerLeaveAttachmentsTable.createdAt);
    res.json(rows);
  },
);

router.post(
  "/manpower/leave-applications/:id/attachments",
  upload.array("files"),
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const app = await loadOwnedLeaveApplication(id, req.manpowerUser!.id);
    if (!app) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const files = req.files as Express.Multer.File[];
    if (!files || files.length === 0) {
      res.status(400).json({ error: "No files uploaded" });
      return;
    }
    const inserted = await db
      .insert(manpowerLeaveAttachmentsTable)
      .values(
        files.map((f) => ({
          leaveApplicationId: id,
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

// Ownership is checked by looking up the attachment's OWN leave
// application and confirming it belongs to the requesting user — the
// attachment id alone reveals nothing about who owns it.
async function loadOwnedAttachment(
  attachmentId: number,
  manpowerUserId: number,
) {
  const [row] = await db
    .select()
    .from(manpowerLeaveAttachmentsTable)
    .where(eq(manpowerLeaveAttachmentsTable.id, attachmentId));
  if (!row) return null;
  const app = await loadOwnedLeaveApplication(
    row.leaveApplicationId,
    manpowerUserId,
  );
  if (!app) return null;
  return row;
}

router.delete(
  "/manpower/leave-attachments/:id",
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
      .delete(manpowerLeaveAttachmentsTable)
      .where(eq(manpowerLeaveAttachmentsTable.id, id));
    fs.unlink(path.join(UPLOADS_DIR, row.filename), () => {});
    res.json({ ok: true });
  },
);

router.get(
  "/manpower/leave-attachments/:id/file",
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
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${row.originalName}"`,
    );
    res.sendFile(filePath);
  },
);

export default router;
