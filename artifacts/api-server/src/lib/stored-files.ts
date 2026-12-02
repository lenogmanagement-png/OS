import path from "path";
import type { Response } from "express";

// Multer decodes multipart file names as latin1 by default, which turns any
// UTF-8 name ("Report – Q3 报告.pdf") into mojibake ("Report â Q3 æ¥å.pdf").
// Every upload route passes this to multer() so names are stored correctly.
export const MULTER_UTF8_FILENAMES = { defParamCharset: "utf8" } as const;

// Rows saved before the fix above hold the latin1-decoded name. If a name
// only uses latin1-range characters and re-decodes cleanly as UTF-8, it was
// one of those, so serve the repaired name. A genuine latin1 name such as
// "café.pdf" is not valid UTF-8 once re-encoded and is left as it is.
export function repairFileName(name: string): string {
  if (!/[\x80-\xff]/.test(name) || /[^\x00-\xff]/.test(name)) return name;
  const decoded = Buffer.from(name, "latin1").toString("utf8");
  return decoded.includes("\uFFFD") ? name : decoded;
}

// Types a browser would execute as a page on our own origin if opened
// inline. These are always downloaded instead of displayed.
const ACTIVE_CONTENT_EXTENSIONS = new Set([
  ".html",
  ".htm",
  ".xhtml",
  ".xht",
  ".shtml",
  ".svg",
  ".svgz",
  ".xml",
  ".js",
  ".mjs",
]);

function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function contentDispositionFor(
  storedPath: string,
  originalName: string | null | undefined,
): string {
  const ext = path.extname(storedPath).toLowerCase();
  const type = ACTIVE_CONTENT_EXTENSIONS.has(ext) ? "attachment" : "inline";
  const name = repairFileName(originalName || path.basename(storedPath));
  // Plain ASCII fallback for old clients, plus the exact UTF-8 name.
  // Writing the raw name straight into the header throws ERR_INVALID_CHAR
  // for characters outside latin1, which surfaced as a 500 on download.
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeRfc5987(name)}`;
}

/** Send an uploaded file safely: correct name, no inline active content. */
export function sendStoredFile(
  res: Response,
  storedPath: string,
  originalName: string | null | undefined,
): void {
  res.setHeader(
    "Content-Disposition",
    contentDispositionFor(storedPath, originalName),
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.sendFile(storedPath);
}
