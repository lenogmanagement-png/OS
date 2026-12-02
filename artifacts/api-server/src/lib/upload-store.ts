import fs from "fs";
import path from "path";
import type { Readable } from "stream";
import type { Response } from "express";
import { contentDispositionFor } from "./stored-files";
import { logger } from "./logger";

// Where uploaded files live.
//
// The app is published as a Replit Autoscale deployment, whose disk is reset
// on every publish and every scale event. Files written only to local disk
// there disappear while their database rows stay, so users see attachments
// that 404. When the Repl has an Object Storage bucket, every upload is
// copied into it and served from it; local disk is only a staging area
// (multer writes there first) and a read fallback for files saved before
// the bucket existed.
//
// UPLOADS_STORAGE env var:
//   unset    use the bucket if the Repl has one, otherwise local disk
//   "object" require the bucket; uploads fail loudly if it is unreachable
//   "local"  never use the bucket (local development without Replit)

export type UploadArea =
  | "attachments"
  | "signatures"
  | "leave"
  | "timesheet"
  | "overtime";

// These match the folders the routes have always written to, so files
// already on disk keep working. They depend on the process working
// directory (repo root in production, artifacts/api-server in dev).
const LOCAL_DIRS: Record<UploadArea, string> = {
  attachments: path.join(process.cwd(), "artifacts", "api-server", "uploads"),
  signatures: path.join(process.cwd(), "uploads", "signatures"),
  leave: path.join(process.cwd(), "artifacts", "api-server", "uploads-leave"),
  timesheet: path.join(
    process.cwd(),
    "artifacts",
    "api-server",
    "uploads-timesheet",
  ),
  overtime: path.join(
    process.cwd(),
    "artifacts",
    "api-server",
    "uploads-overtime",
  ),
};

/** Local folder multer writes into for this area (created if missing). */
export function localUploadDir(area: UploadArea): string {
  const dir = LOCAL_DIRS[area];
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function objectKey(area: UploadArea, filename: string): string {
  // Stored names are generated server side, but never let one escape its
  // area prefix.
  return `uploads/${area}/${path.basename(filename)}`;
}

// ── Bucket backend ──────────────────────────────────────────────────────

export type StoredObject = {
  stream: Readable;
  size?: number;
  contentType?: string;
};

export interface ObjectBackend {
  put(key: string, localPath: string, contentType?: string): Promise<void>;
  get(key: string): Promise<StoredObject | null>;
  remove(key: string): Promise<void>;
}

const SIDECAR = "http://127.0.0.1:1106";

// Same credential setup Replit's own @replit/object-storage client uses:
// the Repl sidecar hands out short-lived Google Cloud tokens.
const REPLIT_ADC = {
  audience: "replit",
  subject_token_type: "access_token",
  token_url: `${SIDECAR}/token`,
  type: "external_account",
  credential_source: {
    url: `${SIDECAR}/credential`,
    format: { type: "json", subject_token_field_name: "access_token" },
  },
  universe_domain: "googleapis.com",
};

async function fetchDefaultBucketId(): Promise<string> {
  const res = await fetch(`${SIDECAR}/object-storage/default-bucket`, {
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) throw new Error(`sidecar returned ${res.status}`);
  const body = (await res.json()) as { bucketId?: unknown };
  if (typeof body.bucketId !== "string" || !body.bucketId) {
    throw new Error("sidecar returned no bucket id");
  }
  return body.bucketId;
}

function isNotFound(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code: unknown }).code === 404
  );
}

async function createReplitBackend(bucketId: string): Promise<ObjectBackend> {
  const { Storage } = await import("@google-cloud/storage");
  const bucket = new Storage({
    credentials: REPLIT_ADC,
    projectId: "",
  } as ConstructorParameters<typeof Storage>[0]).bucket(bucketId);
  return {
    async put(key, localPath, contentType) {
      await bucket.upload(localPath, {
        destination: key,
        resumable: false,
        ...(contentType ? { contentType } : {}),
      });
    },
    async get(key) {
      const file = bucket.file(key);
      try {
        const [meta] = await file.getMetadata();
        return {
          stream: file.createReadStream(),
          size: meta.size != null ? Number(meta.size) : undefined,
          contentType: meta.contentType,
        };
      } catch (err) {
        if (isNotFound(err)) return null;
        throw err;
      }
    },
    async remove(key) {
      await bucket.file(key).delete({ ignoreNotFound: true });
    },
  };
}

let backendPromise: Promise<ObjectBackend | null> | null = null;

async function detectBackend(): Promise<ObjectBackend | null> {
  const mode = (process.env["UPLOADS_STORAGE"] ?? "").toLowerCase();
  if (mode === "local") {
    logger.info("Uploads: local disk only (UPLOADS_STORAGE=local)");
    return null;
  }
  try {
    const bucketId =
      process.env["UPLOADS_BUCKET_ID"] || (await fetchDefaultBucketId());
    const backend = await createReplitBackend(bucketId);
    logger.info({ bucketId }, "Uploads: using Replit Object Storage");
    return backend;
  } catch (err) {
    if (mode === "object") throw err;
    logger.warn(
      { err },
      "Uploads: no Object Storage bucket found, falling back to local disk. " +
        "Files on local disk are lost on every publish of an Autoscale deployment.",
    );
    return null;
  }
}

export function getObjectBackend(): Promise<ObjectBackend | null> {
  if (!backendPromise) {
    backendPromise = detectBackend().catch((err) => {
      // Do not cache a hard failure; try again on the next upload.
      backendPromise = null;
      throw err;
    });
  }
  return backendPromise;
}

/** Tests only: swap in a fake bucket, or null for local disk. */
export function setObjectBackendForTests(backend: ObjectBackend | null): void {
  backendPromise = Promise.resolve(backend);
}

// ── Operations used by the routes ───────────────────────────────────────

type SavedFile = { filename: string; mimetype?: string };

/**
 * Call right after multer has written files into localUploadDir(area) and
 * before the database rows are inserted. Copies each file into the bucket
 * and removes the local staging copy. If any copy fails, every file from
 * this request is cleaned up and the error is thrown, so no row is ever
 * saved pointing at a file that does not exist.
 */
export async function persistUploads(
  area: UploadArea,
  files: SavedFile[],
): Promise<void> {
  const dir = LOCAL_DIRS[area];
  let backend: ObjectBackend | null;
  try {
    backend = await getObjectBackend();
  } catch (err) {
    for (const f of files) fs.unlink(path.join(dir, f.filename), () => {});
    throw err;
  }
  if (!backend) return;
  const uploaded: string[] = [];
  try {
    for (const f of files) {
      const key = objectKey(area, f.filename);
      await backend.put(key, path.join(dir, f.filename), f.mimetype);
      uploaded.push(key);
    }
  } catch (err) {
    for (const key of uploaded) backend.remove(key).catch(() => {});
    for (const f of files) fs.unlink(path.join(dir, f.filename), () => {});
    throw new Error(
      `Could not save the file to storage: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  for (const f of files) fs.unlink(path.join(dir, f.filename), () => {});
}

/** Deletes a stored file from the bucket and from local disk. */
export async function removeUpload(
  area: UploadArea,
  filename: string,
): Promise<void> {
  fs.unlink(path.join(LOCAL_DIRS[area], path.basename(filename)), () => {});
  try {
    const backend = await getObjectBackend();
    await backend?.remove(objectKey(area, filename));
  } catch (err) {
    // The row is already gone; an orphaned object only costs storage.
    logger.warn({ err, area, filename }, "Uploads: could not delete object");
  }
}

/**
 * Streams a stored file to the client: bucket first, then local disk for
 * files saved before Object Storage was set up. Responds 404 JSON when the
 * file is in neither place.
 */
export async function sendUpload(
  res: Response,
  area: UploadArea,
  filename: string,
  originalName: string | null | undefined,
): Promise<void> {
  const safeName = path.basename(filename);
  const backend = await getObjectBackend().catch(() => null);
  let obj: StoredObject | null = null;
  let bucketError: unknown = null;
  if (backend) {
    try {
      obj = await backend.get(objectKey(area, safeName));
    } catch (err) {
      bucketError = err;
      logger.error({ err, area, filename }, "Uploads: bucket read failed");
    }
  }
  const localPath = path.join(LOCAL_DIRS[area], safeName);

  if (!obj && !fs.existsSync(localPath)) {
    if (bucketError) {
      res
        .status(503)
        .json({ error: "File storage is unreachable, please try again." });
      return;
    }
    res.status(404).json({
      error:
        "This file is no longer in storage. It was probably uploaded before " +
        "file storage was made permanent; please upload it again.",
    });
    return;
  }

  res.setHeader(
    "Content-Disposition",
    contentDispositionFor(safeName, originalName),
  );
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (!obj) {
    res.sendFile(localPath);
    return;
  }

  // Type from the extension, like sendFile does, so the inline/attachment
  // decision and the browser's handling stay identical for both sources.
  res.type(path.extname(safeName) || obj.contentType || "bin");
  if (obj.size != null) res.setHeader("Content-Length", String(obj.size));
  await new Promise<void>((resolve) => {
    obj.stream.on("error", (err) => {
      logger.error({ err, area, filename }, "Uploads: stream failed");
      if (!res.headersSent) {
        res.removeHeader("Content-Disposition");
        res.status(500).json({ error: "Could not read the file" });
      } else {
        res.destroy(err);
      }
      resolve();
    });
    obj.stream.on("end", () => resolve());
    obj.stream.pipe(res);
  });
}
