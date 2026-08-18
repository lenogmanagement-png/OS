import { Router, type IRouter, type RequestHandler } from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import { eq } from "drizzle-orm";
import { db, signaturesTable, usersTable } from "@workspace/db";
import { requireAuth, requireSuperAdmin } from "../middlewares/auth";
import { uploadDir } from "../lib/paths";
import { logger } from "../lib/logger";

const router: IRouter = Router();

const UPLOAD_DIR = uploadDir("uploads", "signatures");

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
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB — signatures are small images
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith("image/")) {
      cb(new Error("Only image files are allowed"));
      return;
    }
    cb(null, true);
  },
});

/**
 * Self-service upload, used by the account profile page.
 *
 * Two things differ from the admin upload above. The target user is taken
 * from the session rather than the request body, so this endpoint can only
 * ever write your own signature; and the file must be a real PNG. The admin
 * route stays deliberately permissive about format — it is used to load
 * whatever scan an admin was sent — but a signature someone uploads for
 * themselves is placed onto generated documents, where a JPEG's white box
 * would sit over the page instead of the transparency a PNG carries.
 */
const uploadOwnPng = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (req, _file, cb) =>
      cb(null, `user-${req.user!.id}-${Date.now()}.png`),
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    // Extension and MIME type both have to agree. The extension alone is
    // trivially renamed, and the browser-supplied MIME type alone is not
    // something to trust either.
    const isPng =
      file.mimetype === "image/png" &&
      path.extname(file.originalname).toLowerCase() === ".png";
    if (!isPng) {
      cb(new Error("Your signature must be a PNG image (.png)"));
      return;
    }
    cb(null, true);
  },
});

/**
 * Multer reports a rejected file by calling back with an Error, which the
 * app-wide handler would turn into a 500. A wrong file format or an oversized
 * file is the caller's mistake, not the server's, so it is answered as a 400
 * with multer's own message — which is already the thing the client's toast
 * should say.
 */
/**
 * The uploaded image as base64, for the `data` column. Reading it straight
 * back off disk keeps multer's diskStorage (and therefore the filename
 * scheme, the size limit and the PNG check) exactly as it was — the database
 * copy is an addition, not a replacement.
 *
 * A failure here must not fail the upload: the file is already written, so
 * the worst case is the pre-existing behaviour of serving from disk alone.
 */
async function readAsBase64(fileName: string): Promise<string | null> {
  try {
    const buf = await fs.promises.readFile(path.join(UPLOAD_DIR, fileName));
    return buf.toString("base64");
  } catch (err) {
    logger.warn({ err, fileName }, "Could not read signature for DB storage");
    return null;
  }
}

function acceptUpload(uploader: multer.Multer): RequestHandler {
  return (req, res, next) => {
    uploader.single("signature")(req, res, (err: unknown) => {
      if (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : "Upload rejected",
        });
        return;
      }
      next();
    });
  };
}

router.post(
  "/signatures/me",
  requireAuth,
  acceptUpload(uploadOwnPng),
  async (req, res): Promise<void> => {
    if (!req.file) {
      res.status(400).json({ error: "No signature file uploaded" });
      return;
    }
    const userId = req.user!.id;

    const [existing] = await db
      .select()
      .from(signaturesTable)
      .where(eq(signaturesTable.userId, userId));

    const data = await readAsBase64(req.file.filename);

    if (existing) {
      fs.unlink(path.join(UPLOAD_DIR, existing.fileName), () => {});
      const [updated] = await db
        .update(signaturesTable)
        .set({
          fileName: req.file.filename,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          data,
          // Replacing an admin-uploaded signature with your own transfers
          // authorship — the profile page shows who the current image is from.
          uploadedBy: userId,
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
        data,
        uploadedBy: userId,
      })
      .returning();
    res.status(201).json(created);
  },
);

// Remove your own signature. Separate from the admin delete because that one
// is addressed by signature id and gated on super admin.
router.delete(
  "/signatures/me",
  requireAuth,
  async (req, res): Promise<void> => {
    const [row] = await db
      .select()
      .from(signaturesTable)
      .where(eq(signaturesTable.userId, req.user!.id));
    if (!row) {
      res.status(404).json({ error: "No signature on file" });
      return;
    }
    fs.unlink(path.join(UPLOAD_DIR, row.fileName), () => {});
    await db.delete(signaturesTable).where(eq(signaturesTable.id, row.id));
    res.sendStatus(204);
  },
);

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
  acceptUpload(upload),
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
    const data = await readAsBase64(req.file.filename);

    if (existing) {
      const oldPath = path.join(UPLOAD_DIR, existing.fileName);
      fs.unlink(oldPath, () => {});
      const [updated] = await db
        .update(signaturesTable)
        .set({
          fileName: req.file.filename,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          data,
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
        data,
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
    // The database copy first: it is the one that survives a redeploy.
    if (row.data) {
      const buf = Buffer.from(row.data, "base64");
      res.setHeader("Content-Type", row.mimeType || "image/png");
      res.setHeader("Content-Length", String(buf.length));
      res.send(buf);
      return;
    }

    // Uploaded before the column existed. Serve it off disk and copy it into
    // the database on the way past, so it survives the next release without
    // anyone having to re-upload it.
    const filePath = path.join(UPLOAD_DIR, row.fileName);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: "Signature file missing on disk" });
      return;
    }
    try {
      const buf = await fs.promises.readFile(filePath);
      await db
        .update(signaturesTable)
        .set({ data: buf.toString("base64") })
        .where(eq(signaturesTable.id, row.id));
      res.setHeader("Content-Type", row.mimeType || "image/png");
      res.setHeader("Content-Length", String(buf.length));
      res.send(buf);
    } catch (err) {
      // Backfill is opportunistic — never let it stop the image being served.
      logger.warn({ err, id: row.id }, "Could not backfill signature bytes");
      res.sendFile(filePath);
    }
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
