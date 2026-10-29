import type { JCTContract } from "./jct-ticket";
import petronasLogo from "@/assets/samur-jct-logo.png";
import contractorStamp from "@/assets/contractor-stamp.png";

type Signature = {
  signedByUserId: number;
  signedByName: string;
  signedByPosition: string | null;
  signedAt: string;
};

const money = (value: number | null | undefined) =>
  value == null
    ? ""
    : value.toLocaleString("en-MY", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
const date = (value: string | null | undefined) => {
  if (!value) return "";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? ""
    : parsed.toLocaleDateString("en-GB");
};
const cell = "border border-black px-2 py-1 align-middle";
const band = "border border-black bg-[#d9e2f3] px-2 py-1 font-medium";

/** Samur's client JCT form. Shared by the screen preview and the printed sheet. */
export function SamurJctDocument({
  contract: c,
  jctNo,
  startDate,
  completionDate,
  signature,
  rows,
  total,
}: {
  contract: JCTContract;
  jctNo: string;
  startDate: string | null | undefined;
  completionDate: string | null | undefined;
  signature: Signature | null | undefined;
  rows: { description: string; value: number | null }[];
  total: number | null;
}) {
  return (
    <div
      className="bg-white text-black mx-auto w-full max-w-[820px] p-5 [font-family:Arial,Helvetica,sans-serif] text-[10px] leading-tight [print-color-adjust:exact] [-webkit-print-color-adjust:exact]"
      data-samur-jct
    >
      <table
        className="w-full border-collapse table-fixed"
        style={{ font: "inherit" }}
      >
        <colgroup>
          <col className="w-[20%]" />
          <col className="w-[27%]" />
          <col className="w-[27%]" />
          <col className="w-[26%]" />
        </colgroup>
        <tbody>
          <tr>
            <td className={`${cell} h-[112px] text-center`}>
              <img
                src={petronasLogo}
                alt="PETRONAS"
                className="h-[100px] max-w-full object-contain mx-auto"
              />
            </td>
            <td colSpan={3} className={`${cell} text-center text-[17px]`}>
              JOB COMPLETION TICKET (JCT)
            </td>
          </tr>
          <tr className="h-[58px]">
            <td className={cell}>Project Name</td>
            <td className={cell}>{c.contractTitle ?? ""}</td>
            <td className={cell}>JCT No.</td>
            <td className={`${cell} [overflow-wrap:anywhere]`}>{jctNo}</td>
          </tr>
          <tr className="h-[58px]">
            <td className={cell}>Location</td>
            <td className={cell}>{c.plant ?? ""}</td>
            <td className={cell}>Date</td>
            <td className={cell}>{date(completionDate)}</td>
          </tr>
          <tr className="h-[58px]">
            <td className={cell}>Contract Title</td>
            <td className={cell}>{c.contractTitle ?? ""}</td>
            <td className={cell}>PO/RO No.</td>
            <td className={cell}>{c.poNo ?? ""}</td>
          </tr>
          <tr className="h-[38px]">
            <td className={cell}>OPU/HCU Person Incharge</td>
            <td className={cell}>VELENTINO SIKAYUN JR</td>
            <td className={cell}>PO/RO Value (Specify contract currency)</td>
            <td className={cell}>
              {c.poValue != null ? `RM ${money(c.poValue)}` : ""}
            </td>
          </tr>
          <tr>
            <td rowSpan={2} className={cell}>
              Warranty (If Yes, kindly specify)
            </td>
            <td className={cell}>
              <div className="flex items-center justify-between">
                <span>Yes</span>
                <span
                  role="img"
                  aria-label="Yes, unchecked"
                  className="inline-flex h-3 w-3 shrink-0 items-center justify-center border border-black"
                />
              </div>
            </td>
            <td className={cell}>Work Start Date</td>
            <td className={cell}>{date(startDate)}</td>
          </tr>
          <tr>
            <td className={cell}>
              <div className="flex items-center justify-between">
                <span>No</span>
                <span
                  role="img"
                  aria-label="No, checked"
                  className="inline-flex h-3 w-3 shrink-0 items-center justify-center border border-black leading-none"
                >
                  ✓
                </span>
              </div>
            </td>
            <td className={cell}>Completion Date</td>
            <td className={cell}>{date(completionDate)}</td>
          </tr>
        </tbody>
      </table>
      <div className="border-x border-b border-black">
        <div className={`${band} border-x-0 border-t-0`}>JCT Category</div>
        <div className="grid grid-cols-[9%_1fr]">
          <div className="border-r border-b border-black text-center py-2">
            ✓
          </div>
          <div className="px-1 py-2">Manpower/ Timesheet Summary</div>
          <div className="border-r border-black py-2" />
          <div className="px-1 py-2">Others (Please Specify):</div>
        </div>
        <div className={`${band} border-x-0`}>Payment Mode</div>
        <div className="grid grid-cols-[9%_1fr]">
          <div className="border-r border-b border-black text-center py-2">
            ✓
          </div>
          <div className="px-1 py-2">Lump Sum upon work completion</div>
          <div className="border-r border-black py-2" />
          <div className="px-1 py-2">Progress Milestone (Please Specify):</div>
        </div>
        <div className={`${band} border-x-0`}>
          Supporting document attached: If Yes kindly mark applicable boxes
          below
        </div>
        <div className="grid grid-cols-[9%_38%_9%_44%]">
          <div className="border-r border-b border-black py-2" />
          <div className="border-r border-black px-1 py-2">
            Actual Cost Breakdown
          </div>
          <div className="border-r border-b border-black text-center py-2">
            ✓
          </div>
          <div className="px-1 py-2">
            Signed Timesheet daily/weekly/others (Please specify): As per PO
          </div>
          <div className="border-r border-b border-black py-2" />
          <div className="border-r border-black px-1 py-2">
            Signed Delivery Order
          </div>
          <div className="border-r border-b border-black py-2" />
          <div className="px-1 py-2">
            Others (Please specify):{c.docOtForm ? " OT Form" : ""}
          </div>
          <div className="border-r border-black py-2" />
          <div className="px-1 py-2">Receipt for reimbursable</div>
          <div />
          <div />
        </div>
        <div className={`${band} border-x-0`}>Summary of Completion Work</div>
        <table className="w-full border-collapse" style={{ font: "inherit" }}>
          <thead>
            <tr className="text-center">
              <th className="border-r border-b border-black py-1 w-[9%] font-normal">
                No
              </th>
              <th className="border-r border-b border-black py-1 font-normal">
                Description
              </th>
              <th className="border-b border-black py-1 w-[18%] font-normal">
                Value
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={row.description}>
                <td className="border-r border-b border-black py-1 text-center">
                  {index + 1}
                </td>
                <td className="border-r border-b border-black px-1 py-1">
                  {row.description}
                </td>
                <td className="border-b border-black px-1 py-1 text-right tabular-nums">
                  {money(row.value)}
                </td>
              </tr>
            ))}
            <tr className="font-bold">
              <td colSpan={2} className="border-r border-black px-1 py-1">
                Total
              </td>
              <td className="px-1 py-1 text-right tabular-nums">
                {money(total)}
              </td>
            </tr>
          </tbody>
        </table>
        <div className={`${band} border-x-0`}>Remarks (if any):</div>
        <div className="h-[72px]" />
        <div className="grid grid-cols-2 border-t border-black">
          <div className="border-r border-black">
            <div className="bg-[#d9e2f3] border-b border-black text-center py-3">
              Prepared by:
            </div>
            <div className="h-[112px] flex items-center justify-center gap-3 px-3">
              {signature && (
                <img
                  src={`/api/signatures/user/${signature.signedByUserId}/file`}
                  alt={`Signature of ${signature.signedByName}`}
                  className="max-h-[100px] max-w-[50%] object-contain"
                />
              )}
              <img
                src={contractorStamp}
                alt="Company Stamp"
                className="h-20 max-w-[45%] object-contain mix-blend-multiply"
              />
            </div>
            <div className="px-5 pb-2 space-y-1">
              <div className="border-t border-black" />
              <p>Name: {signature?.signedByName ?? ""}</p>
              <p>Position: {signature?.signedByPosition ?? ""}</p>
              <p>Date: {date(signature?.signedAt)}</p>
            </div>
          </div>
          <div>
            <div className="bg-[#d9e2f3] border-b border-black text-center py-3">
              Approved By (PCFSSB)
            </div>
            <div className="h-[112px]" />
            <div className="px-5 pb-2 space-y-1">
              <div className="border-t border-black" />
              <p>Name:</p>
              <p>Position:</p>
              <p>Date:</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
