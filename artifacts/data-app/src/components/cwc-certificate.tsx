import { useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Printer } from "lucide-react";
import { printArea } from "@/lib/print-utils";
import petronasLogo from "@/assets/petronas-logo.png";
import contractorStamp from "@/assets/contractor-stamp.png";
import { SIGNATORY_NAME, SIGNATORY_TITLE } from "@/lib/document-signatory";
import { SignatureMark } from "@/components/signature-mark";

export type CWCContract = {
  contractId?: number;
  usesMcs?: boolean;
  srfReference?: string | null;
  description?: string | null;
  dateEnd?: string | null;
  tsFromWorker?: string | null;
  ctrNumber?: string | null;
  poNo?: string | null;
  invoiceAmount?: number | null;
  mcsClaimValue?: number | null;
  /**
   * Support Services SoR total from the Stage 4 job completion claim. Those
   * contracts have no MCS, so `mcsClaimValue` is always null for them and
   * this is the equivalent figure — the claim IS their final claim.
   */
  claimTotal?: number | null;
  quotationValue?: number | null;
  contractorName?: string | null;
};

const MYR = (n: number | null | undefined) =>
  n == null
    ? "—"
    : "RM " +
      n.toLocaleString("en-MY", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

const PX_PER_MM = 96 / 25.4;
/* A4 minus the 8mm margins of `@page cwc-a4` in index.css. */
const PAGE_WIDTH_PX = 194 * PX_PER_MM;
const PAGE_HEIGHT_PX = 281 * PX_PER_MM;
const PAGE_ASPECT = PAGE_HEIGHT_PX / PAGE_WIDTH_PX;
/* Bounds on the width the sheet is laid out at before being scaled onto the
   page. Below the lower bound the two-column field rows start to wrap badly. */
const MIN_LAYOUT_WIDTH_PX = 520;
const MAX_LAYOUT_WIDTH_PX = 820;

function formatMYDate(value: string | null | undefined): string {
  if (!value) return "—";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-");
    return `${day}/${month}/${year}`;
  }
  const d = new Date(value);
  if (isNaN(d.getTime())) return value;
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function CWCCertificate({ contract }: { contract: CWCContract }) {
  const c = contract;
  const printRef = useRef<HTMLDivElement>(null);
  const usesMcs = c.usesMcs !== false;
  const completion = useQuery<{ date: string | null }>({
    queryKey: ["mcs-completion-date", c.contractId],
    enabled: usesMcs && !!c.contractId,
    queryFn: async () => {
      const response = await fetch(
        `/api/mcs/completion-date?contractId=${c.contractId}`,
      );
      if (!response.ok)
        throw new Error("Could not load the MCS completion date.");
      return response.json();
    },
  });
  const completionPending =
    usesMcs &&
    !!c.contractId &&
    (completion.isPending || completion.isFetching);
  const completionError = usesMcs && completion.isError;

  /* The printed copy is laid out at a chosen width and then scaled onto the
     page with `zoom` (both driven by the CSS variables read in the
     `.cwc-print-area` print rules in index.css).

     Scaling the sheet to the page WIDTH alone is not enough: at its natural
     820px the sheet is squatter than A4, so it filled the width but stopped
     ~45mm short of the bottom. The width it is laid out at is therefore a
     free variable — a narrower layout wraps more text, which makes the sheet
     taller relative to its width — and this searches for the width whose
     aspect ratio matches the page, so one scale factor fills the sheet in
     both directions.

     Measuring the real DOM rather than hard-coding the numbers is also what
     keeps a long Description of Work on a single page: if the sheet is still
     too tall at its widest, `zoom` falls back to being height-bound and the
     content shrinks to fit instead of spilling onto a second sheet. */
  const handlePrint = () => {
    const el = printRef.current;
    if (el) {
      const heightAt = (w: number) => {
        document.documentElement.style.setProperty(
          "--cwc-print-width",
          `${w}px`,
        );
        return el.getBoundingClientRect().height;
      };

      // h(w)/w falls as w grows, so "blown up to the full page width, does it
      // still fit the page height?" is monotonic in w and a binary search
      // converges on the narrowest — i.e. largest-printing — width that fits.
      let lo = MIN_LAYOUT_WIDTH_PX;
      let hi = MAX_LAYOUT_WIDTH_PX;
      if (heightAt(lo) / lo <= PAGE_ASPECT) {
        hi = lo; // fits even at the narrowest; no point searching
      } else {
        for (let i = 0; i < 10; i++) {
          const mid = (lo + hi) / 2;
          if (heightAt(mid) / mid <= PAGE_ASPECT) hi = mid;
          else lo = mid;
        }
      }

      const width = Math.round(hi);
      const height = heightAt(width) || PAGE_HEIGHT_PX;
      const zoom =
        Math.min(PAGE_WIDTH_PX / width, PAGE_HEIGHT_PX / height) * 0.995;
      // a hair under, so rounding can never overflow onto a second page
      document.documentElement.style.setProperty(
        "--cwc-print-zoom",
        String(zoom),
      );
    }
    // Same rule as the MCS: the document kind, then the SRF it belongs to.
    // srfNo is "—" when the record has no reference; don't put that in a
    // filename.
    printArea("cwc", { fileName: srfNo !== "—" ? `CWC-${srfNo}` : "CWC" });
  };

  const srfNo = c.srfReference || "—";
  const desc = c.description || "—";
  const dateComplete = formatMYDate(
    usesMcs ? completion.data?.date : (c.tsFromWorker ?? c.dateEnd),
  );
  const ctrNo = c.ctrNumber || "—";
  const poNo = c.poNo || "—";
  // Claim first, whichever kind of claim this contract has: the MCS Final
  // Claim for every other SoR type, the Stage 4 job completion claim for
  // Support Services. Then the invoice, then the quotation.
  const finalValue =
    c.mcsClaimValue != null
      ? MYR(c.mcsClaimValue)
      : c.claimTotal != null
        ? MYR(c.claimTotal)
        : c.invoiceAmount != null
          ? MYR(c.invoiceAmount)
          : c.quotationValue != null
            ? MYR(c.quotationValue)
            : "—";
  const contractor = c.contractorName || "—";
  const blank = (v: string) => (v === "—" ? "" : v);

  const checklistItems = [
    "All WORK as specified in this specification has been successfully completed to PC Methanol satisfaction.",
    "All WORK are free from any defects and pass all PC Methanol inspection requirement.",
    "All tools, equipment and material loaned from PC Methanol has been returned in good condition and serviceable condition.",
    "All Housekeeping including cleaning and disposing of all rubbish, left over materials, etc. Has been done by CONTRACTOR to PC Methanol satisfaction.",
    "All CONTRACTOR's belonging has been completely demobilized from the WORKSITE.",
    "All damages to PC Methanol property done by CONTRACTOR has been rectified to PC Methanol satisfaction.",
    "Final close out report has been submitted, reviewed and accepted by PC Methanol.",
  ];

  const certContent = (
    <div className="bg-white text-black mx-auto w-full max-w-[820px] p-6 [font-family:Arial,Helvetica,sans-serif] text-[13px] leading-tight">
      {/* Header box */}
      <div className="flex border border-black">
        <div className="w-[160px] flex items-center justify-center border-r border-black p-2">
          <img
            src={petronasLogo}
            alt="PETRONAS"
            className="h-14 object-contain"
          />
        </div>
        <div className="flex-1 flex flex-col items-center justify-center text-center px-2 py-3">
          <h2 className="font-bold text-[13px]">
            PETRONAS CHEMICALS METHANOL SDN. BHD. (PCMSB)
          </h2>
          <h3 className="font-bold text-[15px] mt-1">
            [ Certificate of Work Completion (CWC) ]
          </h3>
        </div>
      </div>

      {/* Main box */}
      <div className="border border-black mt-2">
        {/* SRF / Description / Date table */}
        <table className="w-full border-collapse text-[12px]">
          <tbody>
            <tr className="bg-gray-200">
              <td className="border-r border-b border-black px-2 py-1 font-bold w-[18%] text-center">
                SRF NO.
              </td>
              <td className="border-r border-b border-black px-2 py-1 font-bold text-center">
                DESCRIPTION OF WORK
              </td>
              <td className="border-b border-black px-2 py-1 font-bold w-[26%] text-center">
                DATE OF COMPLETION
              </td>
            </tr>
            <tr>
              <td className="border-r border-b border-black px-2 py-2 align-middle text-center h-12">
                {blank(srfNo)}
              </td>
              <td className="border-r border-b border-black px-2 py-2 align-middle text-center">
                {blank(desc)}
              </td>
              <td className="border-b border-black px-2 py-2 align-middle text-center">
                {blank(dateComplete)}
              </td>
            </tr>
          </tbody>
        </table>

        {/* Section I header */}
        <div className="bg-gray-200 border-b border-black px-2 py-1 font-bold text-[12px]">
          I. NOTICE OF COMPLETION (BY CONTRACTOR)
        </div>

        {/* Section I body */}
        <div className="px-3 py-3 border-b border-black">
          <p className="mb-3">
            This is to certified that the work covered by :-
          </p>
          <div className="space-y-3">
            <div className="flex gap-8">
              <div className="flex items-end gap-1 flex-1">
                <span className="whitespace-nowrap">(i) * Contractor:</span>
                <span className="border-b border-black flex-1 px-1 font-semibold">
                  {blank(contractor)}
                </span>
              </div>
              <div className="flex items-end gap-1 flex-1">
                <span className="whitespace-nowrap">(ii)* Contract No:</span>
                <span className="border-b border-black flex-1 px-1 font-semibold">
                  {blank(ctrNo)}
                </span>
              </div>
            </div>
            <div className="flex gap-8">
              <div className="flex items-end gap-1 flex-1">
                <span className="whitespace-nowrap">(iii)* PO / RO No.:</span>
                <span className="border-b border-black flex-1 px-1 font-semibold">
                  {blank(poNo)}
                </span>
              </div>
              <div className="flex items-end gap-1 flex-1">
                <span className="whitespace-nowrap">
                  (iv)* Final Value (RM):
                </span>
                <span className="border-b border-black flex-1 px-1 font-semibold">
                  {blank(finalValue)}
                </span>
              </div>
            </div>
          </div>

          <p className="mt-3 mb-2">Has been completed as specified below:</p>
          <ul className="space-y-1.5 text-[12px] pl-8">
            {checklistItems.map((item, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="inline-flex items-center justify-center w-3 h-3 border border-black shrink-0 mt-[3px] leading-none text-[10px] font-bold">
                  ✓
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[12px]">
            And in accordance with the Terms, Conditions and Work specification
            set forth in the said contract.
          </p>

          <div className="grid grid-cols-2 gap-8 items-end">
            {/* The stamp sits ABOVE the caption but out of flow, so this
                column contributes only the caption's own height. In flow it
                was a 96px box, and since the sheet is scaled to fit one A4
                page, that height pushed everything above it — the "And in
                accordance with…" paragraph in particular — upward to make
                room. Out of flow it simply overlaps whatever is above it,
                which is how a stamp lands on a printed form anyway.
                mix-blend-multiply keeps that text readable underneath. */}
            <div className="relative flex flex-col items-center">
              <img
                src={contractorStamp}
                alt="Contractor's Stamp"
                className="absolute bottom-full left-1/2 -translate-x-1/2 -translate-y-2 h-24 object-contain mix-blend-multiply pointer-events-none"
              />
              <p className="font-bold text-[12px]">CONTRACTOR'S STAMP</p>
            </div>
            <div className="space-y-4">
              <div className="flex items-end gap-2">
                <span className="whitespace-nowrap">Signature:</span>
                <span className="border-b border-black flex-1 relative">
                  <SignatureMark className="absolute -bottom-4 left-2" />
                </span>
              </div>
              <div className="flex items-end gap-2">
                <span className="whitespace-nowrap">Name:</span>
                <span className="border-b border-black flex-1 px-1 font-semibold">
                  {SIGNATORY_NAME.toUpperCase()}
                </span>
              </div>
              <div className="flex items-end gap-2">
                <span className="whitespace-nowrap">Title:</span>
                <span className="border-b border-black flex-1 px-1 font-semibold">
                  {SIGNATORY_TITLE}
                </span>
              </div>
              <div className="flex items-end gap-2">
                <span className="whitespace-nowrap">Date:</span>
                <span className="border-b border-black flex-1 px-1 font-semibold">
                  {blank(dateComplete)}
                </span>
              </div>
            </div>
          </div>

          <p className="mt-4 italic text-[11px]">
            *Delete or ✓ or N/A if not applicable.
          </p>
        </div>

        {/* Section II header */}
        <div className="bg-gray-200 border-b border-black px-2 py-1 font-bold text-[12px]">
          II. ACCEPTANCE OF WORK (BY PC METHANOL)
        </div>

        {/* Section II body */}
        <div className="px-3 py-3">
          <p className="mb-3 text-[12px]">
            This is to certify that work described above has been inspected
            under our supervision and is hereby recommended for acceptance.
          </p>

          <table className="w-full border border-black border-collapse text-[12px]">
            <thead>
              <tr className="bg-gray-200">
                <th className="border border-black px-2 py-1 text-left font-bold w-[40%]">
                  Action Parties
                </th>
                <th className="border border-black px-2 py-1 text-center font-bold w-[22%]">
                  Name
                </th>
                <th className="border border-black px-2 py-1 text-center font-bold w-[22%]">
                  Signature
                </th>
                <th className="border border-black px-2 py-1 text-center font-bold">
                  Date
                </th>
              </tr>
            </thead>
            <tbody>
              {["MWC Services/ Requestor", "MFP Services"].map((party, i) => (
                <tr key={i}>
                  <td className="border border-black px-2 py-3 font-semibold">
                    {party}
                  </td>
                  <td className="border border-black"></td>
                  <td className="border border-black"></td>
                  <td className="border border-black"></td>
                </tr>
              ))}
            </tbody>
          </table>

          <p className="mt-3 text-[12px]">
            Based upon the above certification, the work hereby accepted subject
            to terms and conditions of the contract.
          </p>
          <p className="mt-2 font-bold text-[12px]">
            By Company representative for PETRONAS Chemicals Methanol Sdn. Bhd.
          </p>

          <table className="w-full border border-black border-collapse text-[12px] mt-1">
            <thead>
              <tr className="bg-gray-200">
                <th className="border border-black px-2 py-1 text-left font-bold w-[40%]">
                  Action Parties
                </th>
                <th className="border border-black px-2 py-1 text-center font-bold w-[22%]">
                  Name
                </th>
                <th className="border border-black px-2 py-1 text-center font-bold w-[22%]">
                  Signature
                </th>
                <th className="border border-black px-2 py-1 text-center font-bold">
                  Date
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="border border-black px-2 py-3 font-semibold">
                  MAC Services
                </td>
                <td className="border border-black"></td>
                <td className="border border-black"></td>
                <td className="border border-black"></td>
              </tr>
            </tbody>
          </table>

          <p className="mt-3 font-bold text-[12px]">
            **Note: DO NOT process any payment without MAC's approval.
          </p>
        </div>
      </div>

      {/* Footer */}
      <div className="grid grid-cols-3 items-center text-[11px] mt-2 px-1">
        <span></span>
        <span className="text-center">Page 1 of 1</span>
        <span className="text-right">
          PCMSB/CWC (<span className="text-red-600 italic">Ver.4</span>)
        </span>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="bg-card border rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b bg-muted/30 flex items-center justify-between">
          <h3 className="text-sm font-semibold">
            Certificate of Work Completion (CWC)
          </h3>
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-xs gap-1"
            onClick={handlePrint}
            disabled={completionPending || completionError}
          >
            <Printer className="w-3.5 h-3.5" /> Print / Save PDF
          </Button>
        </div>
        {completionError && (
          <p role="alert" className="px-4 pt-3 text-sm text-destructive">
            Could not load the MCS completion date. Reopen this stage to retry.
          </p>
        )}
        <div className="p-4 bg-muted/50">{certContent}</div>
      </div>

      {/* Portalled to be a direct child of <body>: the print rules hide
          body's other children outright (`display: none`, not merely
          `visibility: hidden`) so the app's own width can't make Chrome
          shrink the whole page to fit the paper. Held at the design width
          off-screen at the width handlePrint measures and prints it at. */}
      {createPortal(
        <div
          ref={printRef}
          className="cwc-print-area"
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            width: "var(--cwc-print-width, 820px)",
            opacity: 0,
            pointerEvents: "none",
            zIndex: -1,
          }}
        >
          {certContent}
        </div>,
        document.body,
      )}

      <div className="bg-card border rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b bg-muted/30">
          <h3 className="text-sm font-semibold">Auto-Filled Fields</h3>
        </div>
        <div className="p-4 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
          <div className="space-y-0.5">
            <p className="text-[10px] uppercase text-muted-foreground font-semibold">
              SRF No.
            </p>
            <p className="font-medium">{srfNo}</p>
            <p className="text-[10px] text-muted-foreground">
              Source: SRF Reference
            </p>
          </div>
          <div className="space-y-0.5">
            <p className="text-[10px] uppercase text-muted-foreground font-semibold">
              Description of Work
            </p>
            <p className="font-medium">{desc}</p>
            <p className="text-[10px] text-muted-foreground">
              Source: Description
            </p>
          </div>
          <div className="space-y-0.5">
            <p className="text-[10px] uppercase text-muted-foreground font-semibold">
              Date of Completion
            </p>
            <p className="font-medium">
              {completionPending ? "Loading…" : dateComplete}
            </p>
            <p className="text-[10px] text-muted-foreground">
              {usesMcs
                ? "Source: Last plotted MCS work date across all pages"
                : "Source: TS from Worker / Date End"}
            </p>
          </div>
          <div className="space-y-0.5">
            <p className="text-[10px] uppercase text-muted-foreground font-semibold">
              Contract No.
            </p>
            <p className="font-medium">{ctrNo}</p>
            <p className="text-[10px] text-muted-foreground">
              Source: CTR Number
            </p>
          </div>
          <div className="space-y-0.5">
            <p className="text-[10px] uppercase text-muted-foreground font-semibold">
              PO / RO No.
            </p>
            <p className="font-medium">{poNo}</p>
            <p className="text-[10px] text-muted-foreground">
              Source: PO Number
            </p>
          </div>
          <div className="space-y-0.5">
            <p className="text-[10px] uppercase text-muted-foreground font-semibold">
              Final Value (RM)
            </p>
            <p className="font-medium">{finalValue}</p>
            <p className="text-[10px] text-muted-foreground">
              Source: Final Claim → Invoice Amount → Quotation Value
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
