import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Printer, PenLine, Loader2, X } from "lucide-react";
import { printArea } from "@/lib/print-utils";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/components/auth-provider";
import { isContractSuperAdmin } from "@/lib/auth-api";
import {
  useGetProposalsByContract,
  getGetProposalsByContractQueryKey,
} from "@workspace/api-client-react";
import { SamurJctDocument } from "./samur-jct-document";
import lenogHeader from "@/assets/lenog-header.jpg";
import contractorStamp from "@/assets/contractor-stamp.png";

/**
 * Job Completion Ticket — the Direct SoR contracts' equivalent of the CWC.
 * Every box is filled from the SRF, its PO and its MCS Final Claim; nothing
 * on it is typed. The "Auto-Filled Fields" panel under the sheet names the
 * source of each one on screen.
 */
export type JCTContract = {
  // The SRF itself, whose accepted claim lines make up the work summary.
  contractId?: number;
  runningNumber?: string | null;
  srfReference?: string | null;
  client?: string | null;
  plant?: string | null;
  subLocation?: string | null;
  requester?: string | null;
  // The master contract's description — the contract this SRF hangs off.
  contractTitle?: string | null;
  description?: string | null;
  poNo?: string | null;
  poValue?: number | null;
  dateStart?: string | null;
  dateEnd?: string | null;
  tsFromWorker?: string | null;
  remark?: string | null;
  mcsClaimValue?: number | null;
  invoiceAmount?: number | null;
  quotationValue?: number | null;
  // Stage 7's OT-form flag, which decides whether the ticket's "Others"
  // supporting document is marked. The signed timesheet box is always
  // marked: this ticket only ever accompanies a Manpower/Timesheet Summary,
  // and that summary is the MCS.
  docOtForm?: boolean;
};

type ProposalRow = {
  id: number;
  parentPosition?: string | null;
  position: string;
  rateType?: string | null;
  totalAmount?: number | null;
};

const money = (n: number | null | undefined) =>
  n == null
    ? ""
    : n.toLocaleString("en-MY", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

const PX_PER_MM = 96 / 25.4;
/* A4 minus the 8mm margins of `@page jct-a4` in index.css. */
const PAGE_WIDTH_PX = 194 * PX_PER_MM;
const PAGE_HEIGHT_PX = 281 * PX_PER_MM;
const PAGE_ASPECT = PAGE_HEIGHT_PX / PAGE_WIDTH_PX;
const MIN_LAYOUT_WIDTH_PX = 560;
const MAX_LAYOUT_WIDTH_PX = 820;

/* The blank form prints two numbered rows whether or not there is anything
   to put in them, so a short claim still looks like the form it is. */
const MIN_SUMMARY_ROWS = 2;

/**
 * The ticket number follows the SRF's own running number, zero-padded to
 * three digits — 7 → "007", 76 → "076". A partial claim's decimal suffix is
 * kept as-is ("176.1" → "176.1"), since that suffix is what distinguishes
 * the follow-up claims against one original number.
 */
function jctNumber(runningNumber: string | null | undefined): string {
  const raw = (runningNumber ?? "").trim();
  if (!raw) return "";
  const [whole, ...rest] = raw.split(".");
  const digits = (whole ?? "").replace(/\D/g, "");
  if (!digits) return raw;
  const padded = digits.padStart(3, "0");
  return rest.length ? `${padded}.${rest.join(".")}` : padded;
}

function splitDate(value: string | null | undefined): {
  day: string;
  month: string;
  year: string;
} {
  const empty = { day: "", month: "", year: "" };
  if (!value) return empty;
  const d = new Date(value);
  if (isNaN(d.getTime())) return empty;
  return {
    day: String(d.getDate()).padStart(2, "0"),
    month: String(d.getMonth() + 1).padStart(2, "0"),
    year: String(d.getFullYear()),
  };
}

function formatMYDate(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return value;
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`;
}

function todayStr(): string {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`;
}

/* A tick box on the printed form: a bordered rectangle carrying an X, the
   same shape whether or not it is marked. */
function Box({ checked }: { checked?: boolean }) {
  return (
    <span className="inline-flex items-center justify-center w-[46px] h-[15px] border border-black text-[10px] font-bold leading-none shrink-0">
      {checked ? "X" : ""}
    </span>
  );
}

/* Day / Month / Year triplet, printed as three labelled boxes. */
function DateBoxes({ value }: { value: string | null | undefined }) {
  const { day, month, year } = splitDate(value);
  return (
    <div className="flex gap-2">
      {[
        ["Day", day],
        ["Month", month],
        ["Year", year],
      ].map(([label, v]) => (
        <div key={label} className="flex flex-col items-center">
          <span className="text-[8px] leading-none mb-0.5">{label}</span>
          <span className="inline-flex items-center justify-center w-[52px] h-[15px] border border-black text-[10px] leading-none">
            {v}
          </span>
        </div>
      ))}
    </div>
  );
}

/** The stored "Prepared By" signature on one SRF's ticket, or null. */
type JctSignature = {
  contractId: number;
  signedByUserId: number;
  signedByName: string;
  signedByPosition: string | null;
  signedAt: string;
};

export function JCTTicket({
  contract,
  sorType,
}: {
  contract: JCTContract;
  sorType?: string | null;
}) {
  const c = contract;
  const isSamur = sorType === "Samur SOR";
  const { user } = useAuth();
  const { toast } = useToast();
  const printRef = useRef<HTMLDivElement>(null);
  const [signing, setSigning] = useState(false);

  // Who signed the ticket's Prepared By box. Same model as the MCS sheet's:
  // the server takes the signer from the session and snapshots their name and
  // position, so nothing here can sign as anyone else, and the ticket keeps
  // reading what it said on the day it was signed.
  const { data: signature, refetch: refetchSignature } =
    useQuery<JctSignature | null>({
      queryKey: ["jct-signature", c.contractId],
      queryFn: async () => {
        const res = await fetch(`/api/contracts/${c.contractId}/jct-signature`);
        if (!res.ok) throw new Error("Failed to load the JCT signature");
        return res.json();
      },
      enabled: !!c.contractId,
    });

  const {
    data: plottedDates,
    isPending: datesLoading,
    isError: datesError,
    refetch: refetchDates,
  } = useQuery<{
    startDate: string | null;
    date: string | null;
  }>({
    queryKey: ["mcs-completion-date", c.contractId],
    enabled: isSamur && !!c.contractId,
    queryFn: async () => {
      const res = await fetch(
        `/api/mcs/completion-date?contractId=${c.contractId}`,
        { credentials: "include" },
      );
      if (!res.ok) throw new Error("Failed to load plotted MCS dates");
      return res.json();
    },
  });

  const signTicket = async () => {
    if (!c.contractId) return;
    setSigning(true);
    try {
      const res = await fetch(`/api/contracts/${c.contractId}/jct-signature`, {
        method: "POST",
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error || "Failed to sign the ticket");
      await refetchSignature();
      // A blank position means the account itself has no job title on file —
      // say so, otherwise the empty Position line looks like a bug.
      toast({
        title: "Signed",
        description: body?.signedByPosition
          ? `Prepared By now reads ${body.signedByName} — ${body.signedByPosition}.`
          : `Signed as ${body?.signedByName ?? "you"}, but your account has no position on file — a super admin sets it under Account Profiles.`,
      });
    } catch (err) {
      toast({
        title: "Couldn't sign",
        description: err instanceof Error ? err.message : "Failed to sign",
        variant: "destructive",
      });
    } finally {
      setSigning(false);
    }
  };

  const unsignTicket = async () => {
    if (!c.contractId) return;
    setSigning(true);
    try {
      const res = await fetch(`/api/contracts/${c.contractId}/jct-signature`, {
        method: "DELETE",
      });
      const body = await res.json().catch(() => null);
      if (!res.ok)
        throw new Error(body?.error || "Failed to remove the signature");
      await refetchSignature();
      toast({
        title: "Signature removed",
        description: "The Prepared By box is blank again.",
      });
    } catch (err) {
      toast({
        title: "Couldn't remove signature",
        description: err instanceof Error ? err.message : "Failed to remove",
        variant: "destructive",
      });
    } finally {
      setSigning(false);
    }
  };

  // The accepted Final Claim's line items — one row per Direct SoR rate line,
  // which is exactly what the ticket's work summary lists. Kept on the SRF
  // since the invoice stopped taking them automatically (it only gets them
  // through Import); SRFs accepted before that have none stored, so they
  // fall back to the invoice lines the old sync wrote.
  const { data: jobCompletionLines } = useQuery<ProposalRow[]>({
    queryKey: ["job-completion-lines", c.contractId],
    enabled: !!c.contractId,
    queryFn: async () => {
      const res = await fetch(
        `/api/contracts/${c.contractId}/job-completion-lines`,
        { credentials: "include" },
      );
      if (!res.ok) return [];
      return res.json();
    },
  });
  const { data: invoiceLines } = useGetProposalsByContract(
    c.contractId as number,
    { category: "invoice" },
    {
      query: {
        enabled: !!c.contractId,
        queryKey: getGetProposalsByContractQueryKey(c.contractId as number, {
          category: "invoice",
        }),
      },
    },
  );

  const finalValue =
    c.mcsClaimValue != null
      ? c.mcsClaimValue
      : c.invoiceAmount != null
        ? c.invoiceAmount
        : c.quotationValue != null
          ? c.quotationValue
          : null;

  // One summary row per rate line, summed across every worker claimed
  // against it — the MCS lists the same line once per person, which would
  // otherwise repeat the description down the whole ticket. A line label is
  // qualified with its position only when the same label appears under more
  // than one position, so a single-position claim stays plainly readable.
  const proposals =
    jobCompletionLines && jobCompletionLines.length > 0
      ? jobCompletionLines
      : invoiceLines;
  const summaryRows = useMemo(() => {
    if (isSamur) {
      return [
        {
          description: "Original Purchase Order (PO)",
          value: c.poValue ?? null,
        },
        {
          description: "Variation Order (VO)",
          value:
            c.poValue != null && c.mcsClaimValue != null
              ? Math.round((c.poValue - c.mcsClaimValue) * 100) / 100
              : null,
        },
      ];
    }
    const rows = (proposals ?? []) as ProposalRow[];
    const grouped = new Map<
      string,
      { label: string; position: string; value: number }
    >();
    for (const r of rows) {
      const label = (r.rateType || r.position || "").trim();
      const position = (r.parentPosition || "").trim();
      const key = `${position}||${label}`;
      const value = Number(r.totalAmount ?? 0) || 0;
      const found = grouped.get(key);
      if (found) found.value += value;
      else grouped.set(key, { label, position, value });
    }
    const entries = Array.from(grouped.values());
    const labelCounts = new Map<string, number>();
    for (const e of entries)
      labelCounts.set(e.label, (labelCounts.get(e.label) ?? 0) + 1);
    const built = entries.map((e) => ({
      description:
        (labelCounts.get(e.label) ?? 0) > 1 && e.position
          ? `${e.position} — ${e.label}`
          : e.label,
      value: e.value,
    }));
    // Nothing accepted yet — fall back to the SRF's own description against
    // whatever claim value is known, rather than printing an empty ticket.
    if (built.length === 0 && finalValue != null)
      return [{ description: c.description ?? "", value: finalValue }];
    return built;
  }, [
    proposals,
    finalValue,
    c.description,
    isSamur,
    c.poValue,
    c.mcsClaimValue,
  ]);

  // Samur's requested VO is PO minus claim; its total is the claim itself.
  const summaryTotal = isSamur
    ? (c.mcsClaimValue ?? null)
    : summaryRows.reduce((s, r) => s + (r.value ?? 0), 0);
  const paddedRows = [
    ...summaryRows,
    ...Array.from(
      { length: Math.max(0, MIN_SUMMARY_ROWS - summaryRows.length) },
      () => ({ description: "", value: null as number | null }),
    ),
  ];

  const runningNo = jctNumber(c.runningNumber);
  const jctNo =
    isSamur && runningNo ? `JCT-LNG-MTCE-ROTA-${runningNo}` : runningNo;
  const workStartDate = isSamur
    ? (plottedDates?.startDate ?? null)
    : c.dateStart;
  const completionDate = isSamur
    ? (plottedDates?.date ?? null)
    : (c.tsFromWorker ?? c.dateEnd ?? null);
  // The day the ticket was raised: the signing date once signed, so a
  // reprint months later still shows the date it was actually issued.
  const jctDate = isSamur
    ? formatMYDate(completionDate)
    : signature
      ? formatMYDate(signature.signedAt)
      : todayStr();

  /* Same fit-to-A4 machinery as the CWC: the sheet is laid out at a width
     chosen by measuring the real DOM, then scaled onto the page with `zoom`,
     so it fills an A4 page in both directions at the print dialog's default
     100% scale. See the `.jct-print-area` rules in index.css. */
  const handlePrint = () => {
    const el = printRef.current;
    if (el) {
      const heightAt = (w: number) => {
        document.documentElement.style.setProperty(
          "--jct-print-width",
          `${w}px`,
        );
        return el.getBoundingClientRect().height;
      };
      let lo = MIN_LAYOUT_WIDTH_PX;
      let hi = MAX_LAYOUT_WIDTH_PX;
      if (heightAt(lo) / lo <= PAGE_ASPECT) {
        hi = lo;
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
      document.documentElement.style.setProperty(
        "--jct-print-zoom",
        String(zoom),
      );
    }
    // Same rule as the MCS and the CWC: the document kind, then the SRF.
    printArea("jct", {
      fileName: jctNo ? (isSamur ? jctNo : `JCT-${jctNo}`) : "JCT",
    });
  };

  const label = "border border-black px-1.5 py-1 align-middle";
  const value = "border border-black px-1.5 py-1 align-middle";

  const directTicketContent = (
    <div className="bg-white text-black mx-auto w-full max-w-[820px] p-6 [font-family:Arial,Helvetica,sans-serif] text-[10px] leading-tight">
      <img src={lenogHeader} alt="Lenog" className="w-full h-auto block" />

      <h2 className="text-center font-bold text-[13px] my-2">
        JOB COMPLETION TICKET
      </h2>

      {/* Identity block — SRF and PO details, two label/value pairs a row. */}
      <table className="w-full border-collapse">
        <tbody>
          <tr>
            <td className={`${label} w-[17%]`}>OPU/HCU</td>
            <td className={`${value} w-[33%]`}>{c.client ?? ""}</td>
            <td className={`${label} w-[22%]`}>JCT No.</td>
            <td className={`${value} w-[28%]`}>{jctNo}</td>
          </tr>
          <tr>
            <td className={label}>Location/Area</td>
            <td className={value}>{c.subLocation || c.plant || ""}</td>
            <td className={label}>JCT Date</td>
            <td className={value}>{jctDate}</td>
          </tr>
          <tr>
            <td className={label}>Contract Title</td>
            <td className={value}>{c.contractTitle ?? ""}</td>
            <td className={label}>PO/RO No.</td>
            <td className={value}>{c.poNo ?? ""}</td>
          </tr>
          <tr>
            <td className={label}>OPU/HCU Person In Charge</td>
            <td className={value}>{c.requester ?? ""}</td>
            <td className={label}>PO/RO Value (specify contract currency)</td>
            <td className={value}>
              {c.poValue != null ? `RM ${money(c.poValue)}` : ""}
            </td>
          </tr>
          <tr>
            <td className={label}>Warranty</td>
            <td className={value}>
              <div className="flex items-center gap-2">
                <span>Yes</span>
                <Box />
                <span>No</span>
                <Box checked />
              </div>
            </td>
            <td className={label}>Work Start Date</td>
            <td className={value}>
              <DateBoxes value={c.dateStart} />
            </td>
          </tr>
          <tr>
            <td className={label}>If Yes, kindly specify</td>
            <td className={value}>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="w-[62px] shrink-0">Start Date</span>
                  <DateBoxes value={null} />
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-[62px] shrink-0">End Date</span>
                  <DateBoxes value={null} />
                </div>
              </div>
            </td>
            <td className={label}>Completion Date</td>
            <td className={value}>
              <DateBoxes value={completionDate} />
            </td>
          </tr>
        </tbody>
      </table>

      {/* JCT Category */}
      <div className="border border-black mt-2">
        <div className="border-b border-black px-1.5 py-1">JCT Category:</div>
        <div className="px-1.5 py-1.5 space-y-1.5">
          <div className="flex items-center gap-2">
            <Box checked />
            <span>Manpower / Timesheet Summary</span>
          </div>
          <div className="flex items-center gap-2">
            <Box />
            <span>
              Others (please specify):{" "}
              <span className="inline-block border-b border-black w-[260px]" />
            </span>
          </div>
        </div>
      </div>

      {/* Payment Mode */}
      <div className="border border-black mt-2">
        <div className="border-b border-black px-1.5 py-1">Payment Mode:</div>
        <div className="px-1.5 py-1.5 space-y-1.5">
          <div className="flex items-center gap-2">
            <Box checked />
            <span className="flex-1">Lump sum upon work completion</span>
            <Box />
            <span className="w-[110px]">Unit Rate</span>
          </div>
          <div className="flex items-center gap-2">
            <Box />
            <span>
              Progress milestone (specify progress no.):{" "}
              <span className="inline-block border-b border-black w-[200px]" />
            </span>
          </div>
        </div>
      </div>

      {/* Supporting documents — mirrors Stage 7's checklist. */}
      <div className="border border-black mt-2">
        <div className="border-b border-black px-1.5 py-1 flex items-center gap-2">
          <span className="flex-1">Supporting Document Attached:</span>
          <span>Yes</span>
          <Box checked />
          <span>No</span>
          <Box />
        </div>
        <div className="border-b border-black px-1.5 py-1">
          If Yes, kindly mark applicable boxes below:
        </div>
        <div className="px-1.5 py-1.5 grid grid-cols-2 gap-y-1.5 gap-x-3">
          <div className="flex items-center gap-2">
            <Box />
            <span>Actual Cost Breakdown</span>
          </div>
          <div className="flex items-center gap-2">
            <Box checked />
            <span>Signed Timesheet Daily/Weekly/Others (please specify)</span>
          </div>
          <div className="flex items-center gap-2">
            <Box />
            <span>Signed Delivery Order</span>
          </div>
          <div className="flex items-center gap-2">
            <Box checked={!!c.docOtForm} />
            <span>
              Others (please specify):{" "}
              <span className="inline-block border-b border-black w-[110px] align-bottom">
                {c.docOtForm ? "OT Form" : ""}
              </span>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Box />
            <span>Receipts for Reimbursable</span>
          </div>
        </div>
      </div>

      {/* Summary of completed work — the accepted Final Claim, line by line. */}
      <div className="border border-black mt-2">
        <div className="border-b border-black px-1.5 py-1">
          Summary of Completed Work/Job:
        </div>
        <table className="w-full border-collapse">
          <thead>
            <tr className="font-bold text-center">
              <td className="border border-black px-1.5 py-0.5 w-[8%]">No.</td>
              <td className="border border-black px-1.5 py-0.5">Description</td>
              <td className="border border-black px-1.5 py-0.5 w-[18%]">
                Value
              </td>
            </tr>
          </thead>
          <tbody>
            {paddedRows.map((r, i) => (
              <tr key={i}>
                <td className="border border-black px-1.5 py-1 text-center">
                  {i + 1}
                </td>
                <td className="border border-black px-1.5 py-1">
                  {r.description}
                </td>
                <td className="border border-black px-1.5 py-1 text-right tabular-nums">
                  {r.value != null ? money(r.value) : ""}
                </td>
              </tr>
            ))}
            <tr className="font-bold">
              <td className="border border-black px-1.5 py-1 text-center">
                Total
              </td>
              <td className="border border-black px-1.5 py-1" />
              <td className="border border-black px-1.5 py-1 text-right tabular-nums">
                {summaryRows.length ? money(summaryTotal) : ""}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Remarks */}
      <div className="border border-black mt-2">
        <div className="px-1.5 py-1">Remarks (if any):</div>
        <div className="px-1.5 pb-1 min-h-[46px] whitespace-pre-wrap">
          {c.remark ?? ""}
        </div>
      </div>

      {/* Sign-off */}
      <table className="w-full border-collapse mt-3">
        <tbody>
          <tr>
            <td className="border border-black px-1.5 py-1 w-[38%]">
              Prepared By:
            </td>
            <td className="border border-black px-1.5 py-1 w-[38%]">
              Approved By:
            </td>
            <td className="border border-black px-1.5 py-1 text-center">
              Company Stamp:
            </td>
          </tr>
          <tr>
            <td className="border border-black px-1.5 pt-1 pb-1.5 align-bottom">
              <div className="h-12 flex items-end">
                {signature && (
                  <img
                    src={`/api/signatures/user/${signature.signedByUserId}/file`}
                    alt="Signature"
                    className="h-11 object-contain"
                  />
                )}
              </div>
              <div className="border-t border-black pt-0.5">
                <p>Name: {signature?.signedByName ?? ""}</p>
                <p>Position: {signature?.signedByPosition ?? ""}</p>
                <p>Date: {signature ? formatMYDate(signature.signedAt) : ""}</p>
              </div>
            </td>
            <td className="border border-black px-1.5 pt-1 pb-1.5 align-bottom">
              <div className="h-12" />
              <div className="border-t border-black pt-0.5">
                <p>Name:</p>
                <p>Position:</p>
                <p>Date:</p>
              </div>
            </td>
            <td className="border border-black px-1.5 py-1 text-center align-middle">
              <img
                src={contractorStamp}
                alt="Company Stamp"
                className="h-20 mx-auto object-contain"
              />
            </td>
          </tr>
        </tbody>
      </table>

      <p className="mt-1.5 text-[9px]">**Please mark ⊠ in the applicable box</p>
      <p className="mt-6 text-[9px]">Confidential</p>
    </div>
  );

  const ticketContent = isSamur ? (
    <SamurJctDocument
      contract={c}
      jctNo={jctNo}
      startDate={workStartDate}
      completionDate={completionDate}
      signature={signature}
      rows={summaryRows}
      total={summaryTotal}
    />
  ) : (
    directTicketContent
  );

  return (
    <div className="space-y-4">
      <div className="bg-card border rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b bg-muted/30 flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-sm font-semibold">Job Completion Ticket (JCT)</h3>
          <div className="flex items-center gap-2">
            {signature ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">
                  Signed by{" "}
                  <span className="font-medium text-foreground">
                    {signature.signedByName}
                  </span>
                  {signature.signedByPosition
                    ? `, ${signature.signedByPosition}`
                    : ""}
                  {` on ${formatMYDate(signature.signedAt)}`}
                </span>
                {/* The server enforces this too — showing the button only to
                    the signer and super admins just avoids offering an action
                    that would come back 403. */}
                {(user?.id === signature.signedByUserId ||
                  isContractSuperAdmin(user)) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs gap-1 text-muted-foreground"
                    onClick={unsignTicket}
                    disabled={signing}
                  >
                    {signing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <X className="w-3.5 h-3.5" />
                    )}{" "}
                    Remove Signature
                  </Button>
                )}
              </div>
            ) : (
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs gap-1"
                onClick={signTicket}
                disabled={signing || !c.contractId}
              >
                {signing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <PenLine className="w-3.5 h-3.5" />
                )}{" "}
                Sign as Prepared By
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs gap-1"
              onClick={handlePrint}
              disabled={isSamur && (datesLoading || datesError)}
            >
              <Printer className="w-3.5 h-3.5" /> Print / Save PDF
            </Button>
          </div>
        </div>
        {isSamur && datesError && (
          <div className="px-4 py-2 text-sm text-destructive">
            Could not load plotted MCS dates.{" "}
            <Button variant="link" onClick={() => refetchDates()}>
              Retry
            </Button>
          </div>
        )}
        <div className="p-4 bg-muted/50">{ticketContent}</div>
      </div>

      {/* Portalled to be a direct child of <body>, same as the CWC: the print
          rules hide body's other children outright so the app's own width
          can't make Chrome shrink the whole page to fit the paper. */}
      {createPortal(
        <div
          ref={printRef}
          className="jct-print-area"
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            width: "var(--jct-print-width, 820px)",
            opacity: 0,
            pointerEvents: "none",
            zIndex: -1,
          }}
        >
          {ticketContent}
        </div>,
        document.body,
      )}

      <div className="bg-card border rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b bg-muted/30">
          <h3 className="text-sm font-semibold">Auto-Filled Fields</h3>
        </div>
        <div className="p-4 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
          {[
            [
              "JCT No.",
              jctNo,
              isSamur
                ? "JCT-LNG-MTCE-ROTA- + SRF Running Number"
                : "SRF Running Number, padded to 3 digits",
            ],
            [
              isSamur ? "Project Name" : "OPU/HCU",
              isSamur ? (c.contractTitle ?? "") : (c.client ?? ""),
              isSamur ? "Parent contract’s Description" : "Client",
            ],
            ...(isSamur
              ? [
                  [
                    "Date",
                    jctDate,
                    "Job completion — last date with plotted MCS work",
                  ],
                ]
              : []),
            [
              isSamur ? "Location" : "Location/Area",
              isSamur ? (c.plant ?? "") : c.subLocation || c.plant || "",
              isSamur ? "Plant" : "Sub Location → Plant",
            ],
            [
              "Contract Title",
              c.contractTitle ?? "",
              "Parent contract's Description",
            ],
            [
              "Person In Charge",
              isSamur ? "VELENTINO SIKAYUN JR" : (c.requester ?? ""),
              isSamur ? "Samur SOR designated person in charge" : "Requester",
            ],
            ["PO/RO No.", c.poNo ?? "", "PO Number"],
            [
              "PO/RO Value",
              c.poValue != null ? `RM ${money(c.poValue)}` : "",
              "PO Value",
            ],
            [
              "Work Start Date",
              formatMYDate(workStartDate),
              isSamur ? "First date with plotted MCS work" : "Date Start",
            ],
            [
              "Completion Date",
              formatMYDate(completionDate),
              isSamur
                ? "Last date with plotted MCS work"
                : "TS from Worker → Date End",
            ],
            [
              "Summary Total",
              summaryRows.length && summaryTotal != null
                ? `RM ${money(summaryTotal)}`
                : "",
              isSamur
                ? "Final Claim Amount"
                : "MCS Final Claim, one row per rate line",
            ],
          ].map(([title, val, source]) => (
            <div key={title} className="space-y-0.5">
              <p className="text-[10px] uppercase text-muted-foreground font-semibold">
                {title}
              </p>
              <p className="font-medium">{val || "—"}</p>
              <p className="text-[10px] text-muted-foreground">
                Source: {source}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
