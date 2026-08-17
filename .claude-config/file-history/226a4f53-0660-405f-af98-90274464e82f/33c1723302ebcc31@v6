/**
 * A single page (e.g. Stage 5 of an SRF) can mount more than one printable
 * document at once — the CWC certificate, the Quotation, the MCS timesheet.
 * Calling window.print() with only a `.xxx-print-area { visibility: visible }`
 * CSS rule makes EVERY print area on the page visible at once, not just the
 * one whose button was clicked. This adds a scoped body class right before
 * printing (matched in index.css as `body.printing-mcs .mcs-print-area`,
 * etc.) so only the intended document shows, then removes it afterward.
 */
export type PrintAreaKind =
  | "cwc"
  | "quotation"
  | "mcs"
  | "invoice"
  | "transmittal"
  | "contract-report"
  | "contract-dashboard"
  | "initial-quotation"
  | "manpower-timesheet"
  | "leave-application"
  | "overtime-request"
  | "expense-claim"
  | "toolbox-meeting"
  | "ppe-inspection"
  | "site-inspection";

export function printArea(kind: PrintAreaKind) {
  const className = `printing-${kind}`;
  const body = document.body;
  body.classList.add(className);

  const cleanup = () => body.classList.remove(className);

  // `afterprint` fires once the print dialog closes (print or cancel) in
  // every major browser. The timeout is a safety net only, in case a browser
  // doesn't fire it reliably (some older WebViews), so the class can't get
  // stuck on indefinitely.
  const onAfterPrint = () => {
    cleanup();
    window.removeEventListener("afterprint", onAfterPrint);
  };
  window.addEventListener("afterprint", onAfterPrint);
  const safetyTimeout = window.setTimeout(() => {
    cleanup();
    window.removeEventListener("afterprint", onAfterPrint);
  }, 10_000);

  window.print();

  // If afterprint already fired synchronously (unlikely but harmless), this
  // still clears the pending timeout so it doesn't fire later on a reused page.
  window.addEventListener(
    "afterprint",
    () => window.clearTimeout(safetyTimeout),
    { once: true },
  );
}
