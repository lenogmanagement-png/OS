import { invoicePages } from "@/lib/invoice-pagination";
import { usesCustomSor } from "@/lib/sor-types";
import { Button } from "@/components/ui/button";
import { Printer } from "lucide-react";
import { printArea } from "@/lib/print-utils";
import lenogHeader from "@/assets/lenog-header.jpg";
import { SIGNATORY_NAME } from "@/lib/document-signatory";
import { SignatureMark } from "@/components/signature-mark";
import { ClientAddress, ClientName } from "@/components/client-address";
import {
  useGetContract,
  useGetProposalsByContract,
  getGetContractQueryKey,
  getGetProposalsByContractQueryKey,
} from "@workspace/api-client-react";

type ProposalRow = {
  id: number;
  parentPosition?: string | null;
  position: string;
  serviceDateFrom?: string | null;
  serviceDateTo?: string | null;
  workerName?: string | null;
  itemCode?: string | null;
  rateType?: string | null;
  qty?: number | null;
  uom?: string | null;
  duration?: number | null;
  durationUnit?: string | null;
  unitPrice?: number | null;
  totalAmount?: number | null;
  otHours?: number | null;
};

const ITEMS_PER_PAGE = 6;

const money = (n: number | null | undefined) =>
  n == null
    ? "-"
    : n.toLocaleString("en-MY", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

function formatInvoiceDate(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return value;
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export type InvoiceDocumentProps = {
  contractId?: number;
  parentContractId?: number | null;
  /**
   * The SRF's OWN CTR Code, which follows whichever Section was picked in
   * Stage 1 — not the parent contract's. The client assigns a separate
   * contract code per section, so the parent's code is a different code,
   * not a fallback for a missing one.
   */
  ctrNumber?: string | null;
  invoiceNo?: string | null;
  invoiceDate?: string | null;
  srfReference?: string | null;
  poNo?: string | null;
  description?: string | null;
  // Reuses the same "Attention To" captured in Stage 2 for the Quotation —
  // there's no separate invoice-specific attention field, the contact is
  // normally the same person for both documents on one SRF.
  quotationAttention?: string | null;
  sorType?: string | null;
};

export function InvoiceDocument({
  contractId,
  parentContractId,
  ctrNumber,
  invoiceNo,
  invoiceDate,
  srfReference,
  poNo,
  description,
  quotationAttention,
  sorType,
}: InvoiceDocumentProps) {
  const { data: parentContract } = useGetContract(parentContractId as number, {
    query: {
      enabled: !!parentContractId,
      queryKey: getGetContractQueryKey(parentContractId as number),
    },
  });

  const { data: proposals } = useGetProposalsByContract(
    contractId as number,
    { category: "invoice" },
    {
      query: {
        enabled: !!contractId,
        queryKey: getGetProposalsByContractQueryKey(contractId as number, {
          category: "invoice",
        }),
      },
    },
  );

  const rows: ProposalRow[] = proposals ?? [];
  const isSupportServices = sorType === "Support Services SoR";
  const isDirectSor = usesCustomSor(sorType);
  // Support Services only: an OT HOURS column, with the hours the job
  // completion claim's Payroll Summary Report works out for each OT line.
  // They are stored on the lines at Import, so an invoice imported before
  // the column existed has none and keeps printing in its original layout.
  const showOtHours = isSupportServices && rows.some((r) => r.otHours != null);

  // One numbered "ITEM" row per named worker (falls back to position if a
  // line has no worker name, e.g. one added manually rather than synced
  // from the MCS Final Claim), with its rate variants listed underneath —
  // matches the template's "(NAME: ...)" grouping exactly.
  const groups = (() => {
    const map = new Map<string, ProposalRow[]>();
    for (const row of rows) {
      const worker = row.workerName || row.parentPosition || row.position || "(item)";
      const key = row.serviceDateFrom && row.serviceDateTo
        ? JSON.stringify([worker, row.parentPosition || row.position, row.serviceDateFrom, row.serviceDateTo])
        : worker;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(row);
    }
    return Array.from(map.entries());
  })();

  const pages = invoicePages(groups, ITEMS_PER_PAGE);
  const grandTotal = rows.reduce(
    (sum, r) => sum + (Number(r.totalAmount) || 0),
    0,
  );
  // Same rule as the Quotation: the SRF's own code, set from its Section in
  // Stage 1. This used to print the parent contract's ctrNumber, so an
  // invoice carried the master contract's code instead of the one the client
  // raised the work under.
  const contractNo = ctrNumber || "";
  // Address comes from the MASTER contract, not the SRF — one address per
  // contract, shared by every SRF issued under it.
  // Both halves of the client block follow the MASTER contract, not the
  // SRF's own inherited copy: the contract is where they are keyed in, so
  // correcting the name there reaches every document under it at once.
  const clientAddress = parentContract?.clientAddress ?? null;
  const clientName = parentContract?.client ?? null;
  const paymentTermDays = parentContract?.paymentTermDays ?? null;
  const dateStr = formatInvoiceDate(invoiceDate);

  const docContent = (
    <>
      {pages.length === 0 ? (
        <InvoicePage
          pageIndex={0}
          isLastPage
          groups={[]}
          startingItemNumber={1}
          invoiceNo={invoiceNo}
          dateStr={dateStr}
          srfReference={srfReference}
          poNo={poNo}
          quotationAttention={quotationAttention}
          description={description}
          contractNo={contractNo}
          clientAddress={clientAddress}
          clientName={clientName}
          paymentTermDays={paymentTermDays}
          grandTotal={grandTotal}
          isSupportServices={isSupportServices}
          isDirectSor={isDirectSor}
          showOtHours={showOtHours}
        />
      ) : (
        pages.map((pageGroups, pageIndex) => {
          const startingItemNumber =
            pages.slice(0, pageIndex).reduce((sum, p) => sum + p.length, 0) + 1;
          return (
            <InvoicePage
              key={pageIndex}
              pageIndex={pageIndex}
              isLastPage={pageIndex === pages.length - 1}
              groups={pageGroups}
              startingItemNumber={startingItemNumber}
              invoiceNo={invoiceNo}
              dateStr={dateStr}
              srfReference={srfReference}
              poNo={poNo}
              quotationAttention={quotationAttention}
              description={description}
              contractNo={contractNo}
              clientAddress={clientAddress}
              clientName={clientName}
              paymentTermDays={paymentTermDays}
              grandTotal={grandTotal}
              isSupportServices={isSupportServices}
              isDirectSor={isDirectSor}
              showOtHours={showOtHours}
            />
          );
        })
      )}
    </>
  );

  return (
    <div className="space-y-4">
      <div className="bg-card border rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b bg-muted/30 flex items-center justify-between">
          <h3 className="text-sm font-semibold">Invoice</h3>
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-xs gap-1"
            onClick={() =>
              printArea("invoice", {
                fileName: invoiceNo || `Invoice-${srfReference ?? ""}`,
              })
            }
          >
            <Printer className="w-3.5 h-3.5" /> Print / Save PDF
          </Button>
        </div>
        <div className="p-4 bg-muted/50 space-y-6">
          <div className="invoice-print-area">{docContent}</div>
        </div>
      </div>
    </div>
  );
}

function InvoicePage({
  pageIndex,
  isLastPage,
  groups,
  startingItemNumber,
  invoiceNo,
  dateStr,
  srfReference,
  poNo,
  quotationAttention,
  description,
  contractNo,
  clientAddress,
  clientName,
  paymentTermDays,
  grandTotal,
  isSupportServices,
  isDirectSor,
  showOtHours,
}: {
  pageIndex: number;
  isLastPage: boolean;
  groups: [string, ProposalRow[]][];
  startingItemNumber: number;
  invoiceNo?: string | null;
  dateStr: string;
  srfReference?: string | null;
  poNo?: string | null;
  quotationAttention?: string | null;
  description?: string | null;
  contractNo: string;
  clientAddress?: string | null;
  clientName?: string | null;
  paymentTermDays?: number | null;
  grandTotal: number;
  isSupportServices: boolean;
  isDirectSor: boolean;
  showOtHours: boolean;
}) {
  const useUnitColumns = isSupportServices || isDirectSor;
  // Every column in the item table, for the colSpans below.
  const columnCount = (useUnitColumns ? 9 : 8) + (showOtHours ? 1 : 0);
  return (
    <div className="bg-white text-black mx-auto max-w-[820px] p-6 print:p-0 print:max-w-none print:w-full [font-family:Arial,Helvetica,sans-serif] text-[13px] leading-[15px] print:break-after-page last:print:break-after-auto">
      <img src={lenogHeader} alt="Lenog" className="w-full h-auto block" />

      {/* Client block + Invoice meta table */}
      <div className="flex justify-between mt-3 gap-6">
        <div className="max-w-[55%]">
          <ClientName client={clientName} />
          <ClientAddress clientAddress={clientAddress} />
        </div>
        <table className="text-[13px]">
          <tbody>
            <tr>
              <td className="pr-2 font-semibold whitespace-nowrap">Invoice</td>
              <td className="pr-1">:</td>
              <td className="font-bold">{invoiceNo || ""}</td>
            </tr>
            <tr>
              <td className="pr-2 font-semibold whitespace-nowrap">Your Ref</td>
              <td className="pr-1">:</td>
              <td></td>
            </tr>
            <tr>
              <td className="pr-2 font-semibold whitespace-nowrap">From</td>
              <td className="pr-1">:</td>
              <td></td>
            </tr>
            <tr>
              <td className="pr-2 font-semibold whitespace-nowrap">SRF No</td>
              <td className="pr-1">:</td>
              <td>{srfReference || ""}</td>
            </tr>
            <tr>
              <td className="pr-2 font-semibold whitespace-nowrap">PO No</td>
              <td className="pr-1">:</td>
              <td>{poNo || ""}</td>
            </tr>
            <tr>
              <td className="pr-2 font-semibold whitespace-nowrap">Date</td>
              <td className="pr-1">:</td>
              <td>{dateStr}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <p className="mt-2">Attn : {quotationAttention || ""}</p>

      {pageIndex === 0 ? (
        <>
          <p className="mt-2 font-bold">
            Subject: {(description || "").toUpperCase()}
          </p>
          <div className="flex justify-between items-start mt-2">
            <p>We are please to submit our invoice as follows:</p>
            <p className="font-bold whitespace-nowrap ml-4">
              Contract No: {contractNo}
            </p>
          </div>
        </>
      ) : (
        <p className="mt-2 italic text-[12px] leading-[13.75px]">
          …continued from page {pageIndex}
        </p>
      )}

      {/* Item table */}
      <table className="w-full border-collapse mt-2 text-[12px] leading-[13.75px]">
        <thead>
          <tr>
            <th className="border border-black px-1 py-1 w-8">ITEM</th>
            <th className="border border-black px-1 py-1 w-16">CODE</th>
            <th className="border border-black px-1 py-1">DESCRIPTION</th>
            <th className="border border-black px-1 py-1 w-12">QTY</th>
            <th className="border border-black px-1 py-1 w-14">UOM</th>
            {showOtHours && (
              <th className="border border-black px-1 py-1 w-16">
                OT
                <br />
                HOURS
              </th>
            )}
            {useUnitColumns ? (
              <>
                <th className="border border-black px-1 py-1 w-16">UNIT QTY</th>
                <th className="border border-black px-1 py-1 w-20">UNIT</th>
              </>
            ) : (
              <th className="border border-black px-1 py-1 w-20">
                DURATION
                <br />
                (DAYS/HOURS)
              </th>
            )}
            <th className="border border-black px-1 py-1 w-20">
              UNIT PRICE
              <br />
              (RM)
            </th>
            <th className="border border-black px-1 py-1 w-20">
              TOTAL
              <br />
              (RM)
            </th>
          </tr>
        </thead>
        <tbody>
          {groups.length === 0 ? (
            <tr>
              <td
                colSpan={columnCount}
                className="border border-black px-2 py-4 text-center text-muted-foreground"
              >
                No invoice line items yet — these sync automatically when the
                MCS Final Claim is accepted in Stage 5.
              </td>
            </tr>
          ) : (
            groups.map(([worker, groupRows], gi) => (
              <InvoiceItemGroup
                key={worker}
                itemNumber={startingItemNumber + gi}
                worker={worker}
                rows={groupRows}
                isSupportServices={isSupportServices}
                isDirectSor={isDirectSor}
                showOtHours={showOtHours}
              />
            ))
          )}
        </tbody>
        {isLastPage && groups.length > 0 && (
          <tfoot>
            <tr>
              <td
                colSpan={columnCount - 1}
                className="border border-black px-2 py-1 text-right font-bold"
              >
                TOTAL (RM)
              </td>
              <td className="border border-black px-2 py-1 text-right font-bold">
                {money(grandTotal)}
              </td>
            </tr>
          </tfoot>
        )}
      </table>

      {isLastPage && (
        <div className="mt-4 text-[12px] leading-[13.75px] space-y-1">
          <p>
            <span className="font-semibold">Payment Term:</span>{" "}
            {paymentTermDays ? `${paymentTermDays} Days` : "30 Days"} upon
            issuance of invoice
          </p>
          <p>
            <span className="font-semibold">Validity Term:</span> 30 days valid
            from date of issuance
          </p>
          <p className="font-semibold">Notes: -</p>
          <ol className="list-decimal pl-5 space-y-0.5">
            <li>
              All cheques should be crossed and made payable to LENOG SDN BHD
              <br />
              <span className="font-semibold">Bank: CIMB BANK BERHAD</span>
              <br />
              <span className="font-semibold">Account: 8605434807</span>
            </li>
            <li>
              Goods or services completed are neither returnable nor refundable.
            </li>
          </ol>

          <div className="grid grid-cols-2 gap-8 mt-4">
            {/* Left-aligned as a block: the signature image and the name's
                rule both start at the same edge as "Yours Faithfully,".
                The column used to be text-center, which left the image and
                the rule floating in the middle under a left-aligned label. */}
            <div className="text-left">
              <p>Yours Faithfully,</p>
              {/* Signature and name are both centred on the rule: they share
                  one inline-block that is exactly as wide as the rule, so
                  centring inside it lines the image, the name and the line
                  up with each other. The block itself stays flush left. */}
              <div className="inline-block min-w-[180px] text-center">
                <div className="relative h-16">
                  <SignatureMark className="absolute bottom-0 left-1/2 -translate-x-1/2" />
                </div>
                <p className="border-t border-black pt-1">{SIGNATORY_NAME}</p>
              </div>
            </div>
            <div className="text-right">
              <p>Received by,</p>
              <div className="h-16" />
              <p className="border-t border-black pt-1 inline-block min-w-[180px]">
                &nbsp;
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Same fixed per-rate-type unit labels as the quotation document — kept
// in sync deliberately, since these two documents need to agree on what
// each Support Services rate type actually means.
const SUPPORT_SERVICES_UNIT_LABELS: Record<string, string> = {
  "Basic Salary": "RM/Month",
  "Monthly Management Fee": "Month",
  "Statutory Contribution": "RM/Month",
  "Normal OT Hours": "RM/Month",
  "Sun/PH OT Hours": "RM/Month",
  "Monthly Training Allocation": "RM/Month",
};

const OT_RATE_TYPES = new Set(["Normal OT Hours", "Sun/PH OT Hours"]);

/**
 * The OT HOURS cell: hours with their unit on the two OT lines, "-" on an OT
 * line whose worker has no Basic Salary to work a rate from (the report shows
 * no hours there either), and blank on every other line.
 */
function otHoursCell(row: ProposalRow): string {
  if (!OT_RATE_TYPES.has(row.rateType ?? "")) return "";
  if (row.otHours == null) return "-";
  const hours = Number(row.otHours).toLocaleString("en-MY", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return `${hours} ${Number(row.otHours) === 1 ? "Hour" : "Hours"}`;
}

function InvoiceItemGroup({
  itemNumber,
  worker,
  rows,
  isSupportServices,
  isDirectSor,
  showOtHours,
}: {
  itemNumber: number;
  worker: string;
  rows: ProposalRow[];
  isSupportServices: boolean;
  isDirectSor: boolean;
  showOtHours: boolean;
}) {
  const position = rows[0]?.parentPosition || rows[0]?.position || "";
  const hasWorkerName = !!rows[0]?.workerName;
  const dateRange = rows[0]?.serviceDateFrom && rows[0]?.serviceDateTo
    ? ` (${formatInvoiceDate(rows[0].serviceDateFrom)} to ${formatInvoiceDate(rows[0].serviceDateTo)})`
    : "";
  const useUnitColumns = isSupportServices || isDirectSor;
  return (
    <>
      <tr>
        <td
          className="border border-black px-1 py-1 text-center align-top"
          rowSpan={rows.length + 1}
        >
          {itemNumber}
        </td>
        <td
          className="border border-black px-1 py-1"
          colSpan={(useUnitColumns ? 8 : 7) + (showOtHours ? 1 : 0)}
        >
          {hasWorkerName && (
            <span className="font-bold block">
              (NAME: {(rows[0]?.workerName || worker).toUpperCase()})
            </span>
          )}
          <span className="font-bold">{position}{dateRange}</span>
        </td>
      </tr>
      {rows.map((row) => {
        const dur = Number(row.duration) || 0;
        const total = Number(row.totalAmount) || 0;
        const unitLabel = isDirectSor
          ? row.durationUnit || ""
          : row.rateType
            ? SUPPORT_SERVICES_UNIT_LABELS[row.rateType]
            : undefined;
        return (
          <tr key={row.id}>
            <td className="border border-black px-1 py-1">
              {row.itemCode || ""}
            </td>
            <td className="border border-black px-1 py-1">
              {position} ({row.rateType || ""})
            </td>
            <td className="border border-black px-1 py-1 text-center">
              {row.qty ?? ""}
            </td>
            <td className="border border-black px-1 py-1 text-center">
              {row.uom || ""}
            </td>
            {showOtHours && (
              <td className="border border-black px-1 py-1 text-center whitespace-nowrap">
                {otHoursCell(row)}
              </td>
            )}
            {useUnitColumns ? (
              <>
                <td className="border border-black px-1 py-1 text-center">
                  {dur}
                </td>
                <td className="border border-black px-1 py-1 text-center">
                  {unitLabel || ""}
                </td>
              </>
            ) : (
              <td className="border border-black px-1 py-1 text-center">
                {dur > 0 ? `${dur} ${row.durationUnit || ""}` : ""}
              </td>
            )}
            <td className="border border-black px-1 py-1 text-right">
              {money(row.unitPrice)}
            </td>
            <td className="border border-black px-1 py-1 text-right">
              {total > 0 ? money(total) : "-"}
            </td>
          </tr>
        );
      })}
    </>
  );
}
