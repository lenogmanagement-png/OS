import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import lenogHeader from "@/assets/lenog-header.jpg";

/**
 * The A4 sheet the app's controlled documents are printed on, and the
 * formatting they share.
 *
 * Shared rather than copied because the sheet is the part that has to behave
 * identically everywhere: the same fit-to-page rule and the same "Page N of M"
 * footer. What differs is the masthead. By default it is the Lenog letterhead
 * band with a Doc No in the corner (the offer letters and the Independent
 * Contractor Contract); a document whose template has its own masthead — the
 * CAPA report's ruled title block — passes it as `header` instead.
 */

// ── Formatting ────────────────────────────────────────────────────────────

export const money = (v: string | number | null | undefined) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return "";
  return n.toLocaleString("en-MY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
};

function ordinalSuffix(day: number): string {
  if (day % 100 >= 11 && day % 100 <= 13) return "th";
  return ["th", "st", "nd", "rd"][day % 10] ?? "th";
}

/** "23rd July 2026" — the date style used throughout the templates. */
export function LongDate({ iso }: { iso: string | null | undefined }) {
  if (!iso) return null;
  const d = new Date(`${iso}T00:00:00`);
  if (isNaN(d.getTime())) return <>{iso}</>;
  const day = d.getDate();
  return (
    <>
      {day}
      <sup>{ordinalSuffix(day)}</sup>{" "}
      {d.toLocaleDateString("en-GB", { month: "long" })} {d.getFullYear()}
    </>
  );
}

// ── Shared styles ─────────────────────────────────────────────────────────

export const LINE = "#000000";

export const bodyText: React.CSSProperties = {
  textAlign: "justify",
  margin: "0 0 10px 0",
};

export const table: React.CSSProperties = {
  width: "100%",
  borderCollapse: "collapse",
  tableLayout: "fixed",
};

export const cell: React.CSSProperties = {
  border: `1px solid ${LINE}`,
  padding: "1.5px 5px",
  verticalAlign: "top",
};

export function P({
  children,
  style,
}: {
  children: ReactNode;
  style?: React.CSSProperties;
}) {
  return <p style={{ ...bodyText, ...style }}>{children}</p>;
}

// ── The sheet ─────────────────────────────────────────────────────────────

/**
 * One A4 sheet: letterhead, content, "Page N of M".
 *
 * The sheet is a hard A4 box and its content is zoomed down to fit when it
 * would otherwise spill onto a second physical page. Without that, the
 * document's pagination depends on which font the printing machine happens to
 * have: the templates are set in Calibri, and a machine substituting a wider
 * face (any Linux box, a Mac without Office) reflows every paragraph and
 * turns five sheets into eight. Fitting each sheet keeps the page composition
 * — and therefore the page numbers — true everywhere, at the cost of a few
 * percent of type size on a crowded sheet.
 *
 * `zoom` rather than `transform: scale()` because zoom re-lays the text out
 * at the smaller size, so it still fills the sheet's width; a transform would
 * leave a gutter down the right-hand side.
 *
 * Measured exactly once, guarded on `zoom === 1`: zooming changes the height
 * that would be measured next time round, so re-measuring oscillates and
 * never settles. Only ever shrinks — a short sheet keeps its type size and
 * simply ends early, as the last page of a letter does.
 */
export function Sheet({
  children,
  pageNo,
  pageCount,
  isLast,
  docNo,
  header,
  hideFooter,
}: {
  children: ReactNode;
  pageNo: number;
  pageCount: number;
  isLast: boolean;
  /** Corner Doc No for the default letterhead. Ignored when `header` is set. */
  docNo?: string;
  /** A masthead of the document's own, replacing the letterhead band. */
  header?: ReactNode;
  /**
   * Suppresses the sheet's "Page N of M" footer, for a form that carries the
   * page number in its own masthead — printing it twice is worse than either.
   */
  hideFooter?: boolean;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);

  useLayoutEffect(() => {
    if (zoom !== 1) return;
    const box = boxRef.current;
    const content = contentRef.current;
    if (!box || !content) return;
    const available = box.clientHeight;
    const needed = content.scrollHeight;
    if (!available || !needed || needed <= available) return;
    // The 0.98 is slack, not decoration: scrollHeight is rounded to whole
    // pixels and drops a trailing margin, so fitting to the exact ratio
    // leaves the last line or two sitting on top of the page footer.
    // Floored at 0.6 so a pathological input shrinks the type rather than
    // running off the sheet, but never to something unreadable.
    setZoom(Math.max((available / needed) * 0.98, 0.6));
  }, [zoom]);

  return (
    <div
      className="offer-letter-sheet"
      style={{
        width: "210mm",
        height: "296mm",
        boxSizing: "border-box",
        padding: "10mm 18mm 8mm",
        background: "#ffffff",
        color: "#000000",
        display: "flex",
        flexDirection: "column",
        margin: "0 auto",
        // Deliberately NOT `overflow: hidden`. If the fit above ever fails,
        // the letter must spill visibly onto another sheet rather than have
        // clauses silently clipped out of a legal document.
        breakAfter: isLast ? "auto" : "page",
        pageBreakAfter: isLast ? "auto" : "always",
      }}
    >
      {header ?? (
      <div>
        {/* The intrinsic ratio of lenog-header.jpg (1919 × 313), declared so
            the header reserves its height before the image has loaded. With
            `height: auto` the band measures zero until then, and the fit
            below runs against a sheet that is one header taller than the
            real one — which is how the signature block ended up under the
            page footer. */}
        <img
          src={lenogHeader}
          alt="Lenog"
          style={{
            width: "100%",
            aspectRatio: "1919 / 313",
            height: "auto",
            display: "block",
          }}
        />
        <div style={{ textAlign: "right", fontSize: "8pt", marginBottom: 12 }}>
          {docNo}
        </div>
      </div>
      )}
      {/* The flex child is the box being fitted into; the inner div is what
          zooms, so the measured `available` stays the true remaining height. */}
      <div ref={boxRef} style={{ flex: 1, minHeight: 0 }}>
        <div ref={contentRef} style={{ zoom }}>
          {children}
        </div>
      </div>
      {!hideFooter && (
        <div style={{ textAlign: "center", fontSize: "9pt", paddingTop: 6 }}>
          Page {pageNo} of {pageCount}
        </div>
      )}
    </div>
  );
}

/**
 * The type face both documents are set in. Calibri is what the controlled
 * templates use; Carlito is its metric-compatible clone, so a Linux box
 * renders the same line breaks rather than reflowing the whole document.
 */
export const documentFont: React.CSSProperties = {
  fontFamily: 'Calibri, Carlito, "Segoe UI", Arial, sans-serif',
  fontSize: "11pt",
  lineHeight: 1.24,
  color: "#000000",
};
