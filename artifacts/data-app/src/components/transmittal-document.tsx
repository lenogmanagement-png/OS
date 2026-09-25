import lenogHeader from "@/assets/lenog-header.jpg";
import { printArea, whenPrintAssetsReady } from "@/lib/print-utils";
import { TRANSMITTAL_MAX_ROWS } from "@/lib/transmittal-api";

/**
 * The printed SRF Submission Transmittal sheet.
 *
 * One component for both the sheet being built in the dialog and a saved one
 * being viewed from the register, so the preview, the print and the reprint
 * of an issued document are the same layout by construction rather than by
 * two files agreeing.
 *
 * The sheet is always {@link TRANSMITTAL_MAX_ROWS} rows tall — the blanks are
 * part of the form, not padding, which is why a shorter transmittal still
 * prints the empty grid beneath it.
 */

/* ── Printing ──────────────────────────────────────────────────────────────

   The transmittal must come out as exactly one A4 landscape page.

   A4 landscape is 297 x 210mm; `@page transmittal-a4` leaves a 5mm margin, so
   the usable box is 287 x 200mm. At the 96dpi CSS reference these are the
   pixel figures below — the same units `getBoundingClientRect()` reports, so
   the sheet can be compared against the paper directly.

   The scale is MEASURED rather than hard-coded. A fixed zoom would have to be
   recalibrated by hand every time a column is added, the letterhead is
   swapped, or a remark wraps onto a second line — and the failure mode of
   getting it wrong is silent: the sheet quietly becomes two pages. Measuring
   means the sheet shrinks just enough to fit whatever it actually contains,
   and stays at its natural size when it already fits. */

const MM_TO_PX = 96 / 25.4;
const PAGE_WIDTH_PX = (297 - 10) * MM_TO_PX; // 287mm usable
const PAGE_HEIGHT_PX = (210 - 10) * MM_TO_PX; // 200mm usable

/** The sheet's natural layout width, matching the CSS fallback. */
const LAYOUT_WIDTH_PX = 1050;

/**
 * Scale the hidden print copy onto a single landscape page, then print it.
 *
 * Both the build dialog and the register's viewer call this rather than
 * `printArea("transmittal")` directly, so the two cannot drift into printing
 * the same document at different scales.
 *
 * Waits for the letterhead image first: measuring before it loads reports a
 * shorter sheet, which would compute a zoom that no longer fits once the image
 * appears — and the result of that is a second, nearly-empty page.
 */
export async function printTransmittal(fileName?: string | null) {
  const root = document.documentElement;
  root.style.setProperty("--transmittal-print-width", `${LAYOUT_WIDTH_PX}px`);

  await whenPrintAssetsReady(".transmittal-print-area");

  const el = document.querySelector<HTMLElement>(".transmittal-print-area");
  if (el) {
    const { width, height } = el.getBoundingClientRect();
    if (width > 0 && height > 0) {
      // `* 0.99` keeps a hair in hand so sub-pixel rounding at print time can
      // never tip the sheet over the edge onto a second page.
      const zoom =
        Math.min(PAGE_WIDTH_PX / width, PAGE_HEIGHT_PX / height, 1) * 0.99;
      root.style.setProperty("--transmittal-print-zoom", String(zoom));
    }
  }

  printArea("transmittal", { fileName: fileName ?? null });
}

export type TransmittalRow = {
  ctrNumber: string | null;
  srfReference: string | null;
  section: string | null;
  srfDate: string | null;
  poNo: string | null;
  poValue: number | null;
  poDate: string | null;
  invoiceNo: string | null;
  invoiceAmount: number | null;
};

export function formatTransmittalDate(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return value;
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`;
}

export const transmittalMoney = (n: number | null | undefined) =>
  n == null
    ? ""
    : n.toLocaleString("en-MY", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

const cell: React.CSSProperties = {
  border: "1px solid black",
  padding: "3px",
  textAlign: "center",
};

const HEADINGS = [
  "NO",
  "CTR NO.",
  "SRF NUMBER",
  "SECTION",
  "SRF DATE",
  "PO NO.",
  "PO VALUE",
  "PO DATE",
  "INVOICE NO",
  "INVOICE VALUE",
];

export function TransmittalDocument({
  rows,
  transmittalNo,
  issuedDate,
  remark,
}: {
  rows: TransmittalRow[];
  /** Null while the sheet is still a draft — the number is allocated on save. */
  transmittalNo?: string | null;
  issuedDate?: string | null;
  remark?: string | null;
}) {
  const filled = rows.slice(0, TRANSMITTAL_MAX_ROWS);
  const padded: (TransmittalRow | null)[] = [
    ...filled,
    ...Array(Math.max(0, TRANSMITTAL_MAX_ROWS - filled.length)).fill(null),
  ];
  const totalPo = filled.reduce((s, r) => s + (r.poValue ?? 0), 0);
  const totalInvoice = filled.reduce((s, r) => s + (r.invoiceAmount ?? 0), 0);

  return (
    <div
      className="bg-white text-black"
      style={{ width: "1050px", fontFamily: "Arial, sans-serif" }}
    >
      <img
        src={lenogHeader}
        alt="Lenog"
        style={{ width: "100%", display: "block" }}
      />
      <div
        style={{
          border: "1px solid black",
          padding: "8px",
          textAlign: "center",
          fontWeight: 700,
          fontSize: "13px",
          margin: "10px 0",
        }}
      >
        LENOG SERVICE REQUEST FORM (WORK COMPLETION) SUBMISSION TRANSMITTAL
      </div>

      {/* The reference line. A draft prints nothing here rather than a
          placeholder — the number does not exist until the sheet is issued. */}
      {(transmittalNo || issuedDate) && (
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: "11px",
            marginBottom: "8px",
          }}
        >
          <div style={{ fontWeight: 700 }}>
            {transmittalNo ? `Transmittal No: ${transmittalNo}` : ""}
          </div>
          <div>
            {issuedDate ? `Date: ${formatTransmittalDate(issuedDate)}` : ""}
          </div>
        </div>
      )}

      <table
        style={{ width: "100%", borderCollapse: "collapse", fontSize: "10px" }}
      >
        <thead>
          <tr>
            {HEADINGS.map((h) => (
              <th
                key={h}
                style={{
                  border: "1px solid black",
                  padding: "4px",
                  background: "#f0f0f0",
                  fontWeight: 700,
                }}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {padded.map((r, i) => (
            <tr key={i}>
              <td style={cell}>{i + 1}</td>
              <td style={cell}>{r?.ctrNumber || ""}</td>
              <td style={cell}>{r?.srfReference || ""}</td>
              <td style={cell}>{r?.section || ""}</td>
              <td style={cell}>{formatTransmittalDate(r?.srfDate)}</td>
              <td style={cell}>{r?.poNo || ""}</td>
              <td style={cell}>{r ? transmittalMoney(r.poValue) : ""}</td>
              <td style={cell}>{formatTransmittalDate(r?.poDate)}</td>
              <td style={cell}>{r?.invoiceNo || ""}</td>
              <td style={cell}>{r ? transmittalMoney(r.invoiceAmount) : ""}</td>
            </tr>
          ))}
          <tr style={{ fontWeight: 700 }}>
            <td style={cell}>Total</td>
            <td style={{ border: "1px solid black", padding: "3px" }}></td>
            <td style={cell}>{filled.length}</td>
            <td style={{ border: "1px solid black", padding: "3px" }}></td>
            <td style={{ border: "1px solid black", padding: "3px" }}></td>
            <td style={{ border: "1px solid black", padding: "3px" }}></td>
            <td style={cell}>RM {transmittalMoney(totalPo)}</td>
            <td style={{ border: "1px solid black", padding: "3px" }}></td>
            <td style={{ border: "1px solid black", padding: "3px" }}></td>
            <td style={cell}>RM {transmittalMoney(totalInvoice)}</td>
          </tr>
        </tbody>
      </table>

      {remark && (
        <div style={{ fontSize: "11px", marginTop: "10px" }}>
          <span style={{ fontWeight: 700 }}>Remark: </span>
          {remark}
        </div>
      )}

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          marginTop: "50px",
          fontSize: "11px",
        }}
      >
        <div style={{ width: "45%" }}>
          <p style={{ fontWeight: 700, marginBottom: "40px" }}>Prepared by ;</p>
          <div style={{ borderTop: "1px solid black", paddingTop: "3px" }}>
            Date:
          </div>
        </div>
        <div style={{ width: "45%" }}>
          <p style={{ fontWeight: 700, marginBottom: "40px" }}>Received by ;</p>
          <div style={{ borderTop: "1px solid black", paddingTop: "3px" }}>
            Date:
          </div>
        </div>
      </div>
    </div>
  );
}
