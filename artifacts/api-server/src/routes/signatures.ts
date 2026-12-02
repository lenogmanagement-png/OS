import { Router, type IRouter } from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import { eq } from "drizzle-orm";
import { db, signaturesTable, usersTable } from "@workspace/db";
import { requireAuth, requireSuperAdmin } from "../middlewares/auth";
import { MULTER_UTF8_FILENAMES, sendStoredFile } from "../lib/stored-files";

const router: IRouter = Router();

const UPLOAD_DIR = path.join(process.cwd(), "uploads", "signatures");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const userId = req.body?.userId || "unknown";
    const ext = path.extname(file.originalname) || ".png";
    cb(null, `user-${userId}-${Date.now()}${ext}`);
  },
});
const upload = multer({
  storage,
  ...MULTER_UTF8_FILENAMES,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB — signatures are small images
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith("image/")) {
      cb(new Error("Only image files are allowed"));
      return;
    }
    cb(null, true);
  },
});

// List every signature on file, joined with the user it belongs to — the
// admin page uses this to show who has one and who's still missing one.
router.get(
  "/admin/signatures",
  requireAuth,
  requireSuperAdmin,
  async (_req, res): Promise<void> => {
    const rows = await db
      .select({
        id: signaturesTable.id,
        userId: signaturesTable.userId,
        originalName: signaturesTable.originalName,
        createdAt: signaturesTable.createdAt,
        firstName: usersTable.firstName,
        lastName: usersTable.lastName,
        department: usersTable.department,
        companyType: usersTable.companyType,
      })
      .from(signaturesTable)
      .innerJoin(usersTable, eq(signaturesTable.userId, usersTable.id));
    res.json(rows);
  },
);

// Upload (or replace) the signature for a given user — one per person, so
// uploading again for the same user overwrites the old file and row.
router.post(
  "/admin/signatures",
  requireAuth,
  requireSuperAdmin,
  upload.single("signature"),
  async (req, res): Promise<void> => {
    const userId = parseInt(req.body?.userId, 10);
    if (isNaN(userId)) {
      res.status(400).json({ error: "userId is required" });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: "No signature file uploaded" });
      return;
    }

    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, userId));
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    const [existing] = await db
      .select()
      .from(signaturesTable)
      .where(eq(signaturesTable.userId, userId));

    // Replacing an existing signature — remove the old file from disk so
    // uploads don't accumulate orphaned images over time.
    if (existing) {
      const oldPath = path.join(UPLOAD_DIR, existing.fileName);
      fs.unlink(oldPath, () => {});
      const [updated] = await db
        .update(signaturesTable)
        .set({
          fileName: req.file.filename,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          uploadedBy: req.user!.id,
        })
        .where(eq(signaturesTable.userId, userId))
        .returning();
      res.json(updated);
      return;
    }

    const [created] = await db
      .insert(signaturesTable)
      .values({
        userId,
        fileName: req.file.filename,
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
        uploadedBy: req.user!.id,
      })
      .returning();
    res.status(201).json(created);
  },
);

// Serve the actual signature image for a user — any authenticated user can
// view it (needed later so document-generation code across the app can
// pull it in), not restricted to super admin like the management routes above.
router.get(
  "/signatures/user/:userId/file",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = parseInt(req.params["userId"] as string, 10);
    if (isNaN(userId)) {
      res.status(400).json({ error: "Invalid user id" });
      return;
    }
    const [row] = await db
      .select()
      .from(signaturesTable)
      .where(eq(signaturesTable.userId, userId));
    if (!row) {
      res.status(404).json({ error: "No signature on file for this user" });
      return;
    }
    const filePath = path.join(UPLOAD_DIR, row.fileName);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: "Signature file missing on disk" });
      return;
    }
    sendStoredFile(res, filePath, row.originalName);
  },
);

// Remove a signature — deletes both the DB row and the file on disk.
router.delete(
  "/admin/signatures/:id",
  requireAuth,
  requireSuperAdmin,
  async (req, res): Promise<void> => {
    const id = parseInt(req.params["id"] as string, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [row] = await db
      .select()
      .from(signaturesTable)
      .where(eq(signaturesTable.id, id));
    if (!row) {
      res.status(404).json({ error: "Signature not found" });
      return;
    }
    const filePath = path.join(UPLOAD_DIR, row.fileName);
    fs.unlink(filePath, () => {});
    await db.delete(signaturesTable).where(eq(signaturesTable.id, id));
    res.sendStatus(204);
  },
);

export default router;
