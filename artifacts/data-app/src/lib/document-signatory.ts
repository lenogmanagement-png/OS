import faiqSignature from "@/assets/faiq-signature.png";

/**
 * The person who signs Lenog's outgoing documents — quotations, invoices,
 * and the CWC.
 *
 * Kept here rather than typed into each document because the signatory had
 * drifted across four separate files (both quotation documents, the invoice,
 * and the CWC certificate), so changing who signs meant finding all four.
 * The CWC prints the name in caps; that's a rendering choice at the call
 * site, not a second spelling.
 */
export const SIGNATORY_NAME = "Muhammad Fa'iq Aim Bin Jusnih";

/** Printed under Name on the CWC only — the other documents don't show it. */
export const SIGNATORY_TITLE = "MANAGER";

/**
 * The signature image used on every one of those documents. Replacing the
 * signatory means replacing this file too — the name and the image have to
 * belong to the same person.
 */
export const SIGNATORY_SIGNATURE = faiqSignature;
