import { Router, type IRouter } from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import { eq } from "drizzle-orm";
import {
  db,
  manpowerClaimSubmissionsTable,
  manpowerClaimAttachmentsTable,
} from "@workspace/db";
import { requireManpowerAuth } from "../middlewares/manpowerAuth";
import { uploadDir } from "../lib/paths";

const UPLOADS_DIR = uploadDir("uploads-claims");

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
  },
});

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const upload = multer({ storage, limits: { fileSize: MAX_FILE_SIZE } });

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

router.use("/manpower/claims/:id/attachments", requireManpowerAuth);
router.use("/manpower/claim-attachments", requireManpowerAuth);

async function loadOwnedClaim(id: number, manpowerUserId: number) {
  const [row] = await db
    .select()
    .from(manpowerClaimSubmissionsTable)
    .where(eq(manpowerClaimSubmissionsTable.id, id));
  if (!row || row.manpowerUserId !== manpowerUserId) return null;
  return row;
}

router.get("/manpower/claims/:id/attachments", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const claim = await loadOwnedClaim(id, req.manpowerUser!.id);
  if (!claim) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  const rows = await db
    .select()
    .from(manpowerClaimAttachmentsTable)
    .where(eq(manpowerClaimAttachmentsTable.claimId, id))
    .orderBy(manpowerClaimAttachmentsTable.createdAt);
  res.json(rows);
});

router.post(
  "/manpower/claims/:id/attachments",
  handleUpload,
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const claim = await loadOwnedClaim(id, req.manpowerUser!.id);
    if (!claim) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const files = req.files as Express.Multer.File[];
    if (!files || files.length === 0) {
      res.status(400).json({ error: "No files uploaded" });
      return;
    }
    const inserted = await db
      .insert(manpowerClaimAttachmentsTable)
      .values(
        files.map((f) => ({
          claimId: id,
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
    .from(manpowerClaimAttachmentsTable)
    .where(eq(manpowerClaimAttachmentsTable.id, attachmentId));
  if (!row) return null;
  const claim = await loadOwnedClaim(row.claimId, manpowerUserId);
  if (!claim) return null;
  return row;
}

router.delete(
  "/manpower/claim-attachments/:id",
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
    // A receipt supporting a claim HR has already signed is part of what was
    // signed off on — pulling it out afterwards would leave the signed form
    // referring to evidence that no longer exists.
    const [claim] = await db
      .select()
      .from(manpowerClaimSubmissionsTable)
      .where(eq(manpowerClaimSubmissionsTable.id, row.claimId));
    if (claim?.verifiedByUserId) {
      res.status(400).json({
        error:
          "This claim has been signed by HR — its supporting documents can no longer be removed.",
      });
      return;
    }
    await db
      .delete(manpowerClaimAttachmentsTable)
      .where(eq(manpowerClaimAttachmentsTable.id, id));
    fs.unlink(path.join(UPLOADS_DIR, row.filename), () => {});
    res.json({ ok: true });
  },
);

router.get(
  "/manpower/claim-attachments/:id/file",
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
