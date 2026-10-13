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
  itemCode?: string | null;
  rateType?: string | null;
  workerName?: string | null;
  qty?: number | null;
  uom?: string | null;
  duration?: number | null;
  durationUnit?: string | null;
  unitPrice?: number | null;
  totalAmount?: number | null;
};

const ITEMS_PER_PAGE = 6;

const money = (n: number | null | undefined) =>
  n == null
    ? "-"
    : n.toLocaleString("en-MY", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

function formatQuotationDate(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return value;
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export type QuotationDocumentProps = {
  contractId?: number;
  parentContractId?: number | null;
  ctrNumber?: string | null;
  quotationNo?: string | null;
  quotationDate?: string | null;
  srfReference?: string | null;
  description?: string | null;
  quotationAttention?: string | null;
  sorType?: string | null;
  showWorkerNames?: boolean;
};

export function QuotationDocument({
  contractId,
  parentContractId,
  ctrNumber,
  quotationNo,
  quotationDate,
  srfReference,
  description,
  quotationAttention,
  sorType,
  showWorkerNames = true,
}: QuotationDocumentProps) {
  // The Client Address lives on the MASTER contract, so it is fetched the
  // same way the invoice document fetches its parent. Same query key, so
  // this shares the cache entry the contract form has already loaded.
  const { data: parentContract } = useGetContract(parentContractId as number, {
    query: {
      enabled: !!parentContractId,
      queryKey: getGetContractQueryKey(parentContractId as number),
    },
  });

  const { data: proposals } = useGetProposalsByContract(
    contractId as number,
    { category: "quotation" },
    {
      query: {
        enabled: !!contractId,
        queryKey: getGetProposalsByContractQueryKey(contractId as number, {
          category: "quotation",
        }),
      },
    },
  );

  const rows: ProposalRow[] = proposals ?? [];
  const isSupportServices = sorType === "Support Services SoR";
  const isDirectSor = usesCustomSor(sorType);

  // One numbered "ITEM" row per position. For Support Services, grouping
  // also includes the worker (or row id, as a fallback) so two different
  // people sharing the same position each get their own separate numbered
  // group. For Fixed Rate there's no worker at all — every rate variant of
  // the same position (Daily Normal, Monthly, Hourly, OT, etc.) is meant
  // to sit together under one item number, so grouping there is by
  // position alone. showWorkerNames only ever affects the printed label,
  // never which rows land in which group.
  const groups = (() => {
    const map = new Map<
      string,
      { basePosition: string; label: string; rows: ProposalRow[] }
    >();
    for (const row of rows) {
      const basePosition = row.parentPosition || row.position || "(item)";
      const groupKey = isSupportServices
        ? `${basePosition}::${row.workerName || row.id}`
        : basePosition;
      const label =
        showWorkerNames && row.workerName
          ? `${basePosition} - ${row.workerName}`
          : basePosition;
      if (!map.has(groupKey))
        map.set(groupKey, { basePosition, label, rows: [] });
      map.get(groupKey)!.rows.push(row);
    }
    return Array.from(map.values());
  })();

  const pages = chunk(groups, ITEMS_PER_PAGE);
  const grandTotal = rows.reduce(
    (sum, r) => sum + (Number(r.totalAmount) || 0),
    0,
  );
  // Contract No now follows the SRF's OWN ctrNumber — which itself follows
  // whichever Section was picked in Stage 1 — not the parent contract's own
  // (unrelated) ctrNumber. See Stage 1's Section select for where this gets set.
  const contractNo = ctrNumber || "";
  // Both halves of the client block follow the MASTER contract, not the
  // SRF's own inherited copy: the contract is where they are keyed in, so
  // correcting the name there reaches every document under it at once.
  const clientAddress = parentContract?.clientAddress ?? null;
  const clientName = parentContract?.client ?? null;
  const dateStr = formatQuotationDate(quotationDate);

  const docContent = (
    <>
      {pages.length === 0 ? (
        <QuotationPage
          pageIndex={0}
          isLastPage
          groups={[]}
          startingItemNumber={1}
          quotationNo={quotationNo}
          dateStr={dateStr}
          srfReference={srfReference}
          quotationAttention={quotationAttention}
          description={description}
          contractNo={contractNo}
          clientAddress={clientAddress}
          clientName={clientName}
          grandTotal={grandTotal}
          isSupportServices={isSupportServices}
          isDirectSor={isDirectSor}
        />
      ) : (
        pages.map((pageGroups, pageIndex) => {
          const startingItemNumber =
            pages.slice(0, pageIndex).reduce((sum, p) => sum + p.length, 0) + 1;
          return (
            <QuotationPage
              key={pageIndex}
              pageIndex={pageIndex}
              isLastPage={pageIndex === pages.length - 1}
              groups={pageGroups}
              startingItemNumber={startingItemNumber}
              quotationNo={quotationNo}
              dateStr={dateStr}
              srfReference={srfReference}
              quotationAttention={quotationAttention}
              description={description}
              contractNo={contractNo}
              clientAddress={clientAddress}
              clientName={clientName}
              grandTotal={grandTotal}
              isSupportServices={isSupportServices}
              isDirectSor={isDirectSor}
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
          <h3 className="text-sm font-semibold">Quotation</h3>
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-xs gap-1"
            onClick={() =>
              printArea("quotation", {
                fileName: quotationNo || `Quotation-${srfReference ?? ""}`,
              })
            }
          >
            <Printer className="w-3.5 h-3.5" /> Print / Save PDF
          </Button>
        </div>
        <div className="p-4 bg-muted/50 space-y-6">
          <div className="quotation-print-area">{docContent}</div>
        </div>
      </div>
    </div>
  );
}

function QuotationPage({
  pageIndex,
  isLastPage,
  groups,
  startingItemNumber,
  quotationNo,
  dateStr,
  srfReference,
  quotationAttention,
  description,
  contractNo,
  clientAddress,
  clientName,
  grandTotal,
  isSupportServices,
  isDirectSor,
}: {
  pageIndex: number;
  isLastPage: boolean;
  groups: { basePosition: string; label: string; rows: ProposalRow[] }[];
  startingItemNumber: number;
  quotationNo?: string | null;
  dateStr: string;
  srfReference?: string | null;
  quotationAttention?: string | null;
  description?: string | null;
  contractNo: string;
  clientAddress?: string | null;
  clientName?: string | null;
  grandTotal: number;
  isSupportServices: boolean;
  isDirectSor: boolean;
}) {
  // Support Services and Direct SoR share the same column shape (UNIT
  // QTY / UNIT) — they only differ in where the unit text comes from:
  // Support Services looks it up from a fixed, known set of rate-type
  // names; Direct SoR's rate types are arbitrary and user-typed, so its
  // unit has to come from what was actually stored on the line itself.
  const useUnitColumns = isSupportServices || isDirectSor;
  return (
    <div className="bg-white text-black mx-auto max-w-[820px] p-6 print:p-0 print:max-w-none print:w-full [font-family:Arial,Helvetica,sans-serif] text-[12px] leading-tight print:break-after-page last:print:break-after-auto">
      <img src={lenogHeader} alt="Lenog" className="w-full h-auto block" />

      {/* Client block + Quotation meta table */}
      <div className="flex justify-between mt-3 gap-6">
        <div className="max-w-[55%]">
          <ClientName client={clientName} />
          <ClientAddress clientAddress={clientAddress} />
        </div>
        <table className="text-[12px]">
          <tbody>
            <tr>
              <td className="pr-2 font-semibold whitespace-nowrap">
                Quotation
              </td>
              <td className="pr-1">:</td>
              <td className="font-bold">{quotationNo || ""}</td>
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
            <p>
              Thank You for your inquiry. We are please to submit our quote as
              follows:
            </p>
            <p className="font-bold whitespace-nowrap ml-4">
              Contract No: {contractNo}
            </p>
          </div>
        </>
      ) : (
        <p className="mt-2 italic text-[11px]">
          …continued from page {pageIndex}
        </p>
      )}

      {/* Item table */}
      <table className="w-full border-collapse mt-2 text-[11px]">
        <thead>
          <tr>
            <th className="border border-black px-1 py-1 w-8">ITEM</th>
            <th className="border border-black px-1 py-1 w-16">CODE</th>
            <th className="border border-black px-1 py-1">DESCRIPTION</th>
            <th className="border border-black px-1 py-1 w-12">QTY</th>
            <th className="border border-black px-1 py-1 w-14">UOM</th>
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
                colSpan={useUnitColumns ? 9 : 8}
                className="border border-black px-2 py-4 text-center text-muted-foreground"
              >
                No quotation line items added in Stage 2 yet.
              </td>
            </tr>
          ) : (
            groups.map((group, gi) => (
              <QuotationItemGroup
                key={group.label}
                itemNumber={startingItemNumber + gi}
                group={group}
                isSupportServices={isSupportServices}
                isDirectSor={isDirectSor}
              />
            ))
          )}
        </tbody>
        {isLastPage && groups.length > 0 && (
          <tfoot>
            <tr>
              <td
                colSpan={useUnitColumns ? 8 : 7}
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
        <div className="mt-4 text-[11px] space-y-1">
          <p>
            <span className="font-semibold">Payment Term:</span> 30 Days upon
            issuance of invoice
          </p>
          <p>
            <span className="font-semibold">Validity Term:</span> 30 days valid
            from date of issuance
          </p>
          <p className="font-semibold">Notes: -</p>
          <ol className="list-decimal pl-5 space-y-0.5">
            <li>
              Prices are subjected to change without prior notice. We hope that
              our quotation is favourable to you and look forward to receive
              your valued order in due course.
            </li>
            <li>
              All manpower rates quoted are based on the information provided.
              Any thereafter changes to the manhours, as indicated on the
              timesheet, will be charged at the rate stated above.
            </li>
            <li>
              The quotation is based on estimated duration and the daily
              manpower rate. Any additional work beyond this will be considered
              a cost impact.
            </li>
            <li>
              This offered has been prepared based on the information available
              at the time of such preparation. Any variations in specifications
              or scope may render this offer invalid or subject to review and
              re-quotation.
            </li>
            <li>
              A standby rate will be imposed on the customer for our manpower
              and tools, as per the rate stated above.
            </li>
            <li>
              Lenog's job scope is limited to the aforementioned items only. Any
              additional work beyond this will be considered a cost impact.
            </li>
          </ol>
          <p className="font-bold mt-2">
            We trust that our offer complies with your requirements, and we look
            forward to receive your official order soon.
          </p>

          <div className="grid grid-cols-2 gap-8 mt-4">
            <div>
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
            {/* Right-aligned as a block, mirroring the left column: the
                label and the signature rule both end at the column's right
                edge. Without text-right the inline-block rule collapsed to
                the left of the column instead. */}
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

// Fixed per-rate-type display units for Support Services SoR lines — matches
// the reference layout: money-based rates show "RM/Month", count-based
// rates show "Unit/Month".
const SUPPORT_SERVICES_UNIT_LABELS: Record<string, string> = {
  "Basic Salary": "RM/Month",
  "Monthly Management Fee": "Month",
  "Statutory Contribution": "RM/Month",
  "Normal OT Hours": "RM/Month",
  "Sun/PH OT Hours": "RM/Month",
  "Monthly Training Allocation": "RM/Month",
};

function QuotationItemGroup({
  itemNumber,
  group,
  isSupportServices,
  isDirectSor,
}: {
  itemNumber: number;
  group: { basePosition: string; label: string; rows: ProposalRow[] };
  isSupportServices: boolean;
  isDirectSor: boolean;
}) {
  const { basePosition, label, rows } = group;
  const useUnitColumns = isSupportServices || isDirectSor;
  const colSpan = useUnitColumns ? 8 : 7;
  return (
    <>
      <tr>
        <td
          className="border border-black px-1 py-1 text-center align-top"
          rowSpan={rows.length + 1}
        >
          {itemNumber}
        </td>
        <td className="border border-black px-1 py-1" colSpan={colSpan}>
          <span className="font-bold">{label}</span>
        </td>
      </tr>
      {rows.map((row) => {
        const dur = Number(row.duration) || 0;
        const total = Number(row.totalAmount) || 0;
        // Support Services' units come from a fixed, known lookup keyed
        // by its predefined rate-type names. Direct SoR has no such fixed
        // set — its rate types are whatever the user typed as a line
        // label — so its unit has to be the real value stored on the
        // line itself (row.durationUnit), not looked up from anywhere.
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
              {basePosition} ({row.rateType || ""})
            </td>
            <td className="border border-black px-1 py-1 text-center">
              {row.qty ?? ""}
            </td>
            <td className="border border-black px-1 py-1 text-center">
              {row.uom || ""}
            </td>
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
                {`${dur} ${row.durationUnit || ""}`.trim()}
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
