import { ClassicStyle } from "@/lib/style-scope";
import { useMemo, useState } from "react";
import { useLocation, useParams, useSearch, Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowLeft, ArrowUp, ArrowUpDown, Layers } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import SrfList, { type ChildRecord } from "@/components/srf-list";

/**
 * Dashboard drill-downs share their query and filter handling. Pop-ups show a
 * compact summary; saved standalone links retain the full SRF list.
 */

interface DrilldownResponse {
  bucket: string;
  label: string;
  count: number;
  rows: (ChildRecord & {
    parentContractId?: number | null;
    parentContractName?: string | null;
  })[];
}

const moneyValue = (value: number | string | null | undefined) => {
  if (value == null || value === "") return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
};

const money = (value: number | string | null | undefined) => {
  const amount = moneyValue(value);
  return amount == null
    ? "—"
    : `RM ${amount.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

type AmountField = "poValue" | "invoiceAmount";

function DrilldownTable({
  rows,
  pendingToSc,
}: {
  rows: DrilldownResponse["rows"];
  pendingToSc: boolean;
}) {
  const [sort, setSort] = useState<{ field: AmountField; direction: "ascending" | "descending" } | null>(null);
  const sortedRows = useMemo(() => {
    if (!pendingToSc || !sort) return rows;
    return [...rows].sort((a, b) => {
      const left = moneyValue(a[sort.field]);
      const right = moneyValue(b[sort.field]);
      if (left == null || right == null) return Number(left == null) - Number(right == null);
      return sort.direction === "ascending" ? left - right : right - left;
    });
  }, [rows, pendingToSc, sort]);
  const invoiceTotal = pendingToSc
    ? rows.reduce((sum, row) => sum + (moneyValue(row.invoiceAmount) ?? 0), 0)
    : 0;

  const amountHeader = (field: AmountField, label: string) => {
    const direction = sort?.field === field ? sort.direction : undefined;
    const Icon = direction === "ascending" ? ArrowUp : direction === "descending" ? ArrowDown : ArrowUpDown;
    return (
      <th
        scope="col"
        aria-sort={pendingToSc ? direction : undefined}
        className="px-3 py-2 text-right font-semibold whitespace-nowrap"
      >
        {pendingToSc ? (
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-sm hover:underline focus-visible:outline focus-visible:outline-2"
            onClick={() => setSort({
              field,
              direction: direction === "ascending" ? "descending" : "ascending",
            })}
          >
            {label}
            <Icon className="h-3 w-3" aria-hidden="true" />
          </button>
        ) : label}
      </th>
    );
  };

  return (
    <div className="overflow-auto rounded-lg border">
      <table className="w-full text-xs border-collapse">
        <thead className="bg-muted">
          <tr className="border-b">
            <th
              scope="col"
              className="px-3 py-2 text-left font-semibold whitespace-nowrap"
            >
              SRF Reference
            </th>
            <th scope="col" className="px-3 py-2 text-left font-semibold">
              Description
            </th>
            <th
              scope="col"
              className="px-3 py-2 text-right font-semibold whitespace-nowrap"
            >
              Quotation Value
            </th>
            {amountHeader("poValue", "PO Value")}
            <th
              scope="col"
              className="px-3 py-2 text-left font-semibold whitespace-nowrap"
            >
              SRF Submission
            </th>
            {amountHeader("invoiceAmount", "Invoice Amount")}
            <th
              scope="col"
              className="px-3 py-2 text-left font-semibold whitespace-nowrap"
            >
              ERP Status
            </th>
          </tr>
        </thead>
        <tbody>
          {sortedRows.map((row) => (
            <tr
              key={row.id}
              className="border-b last:border-0 hover:bg-muted/20"
            >
              <td className="px-3 py-2 whitespace-nowrap">
                <Link
                  href={
                    row.parentContractId != null
                      ? `/contracts/${row.parentContractId}?srf=${row.id}`
                      : `/contracts/${row.id}`
                  }
                  className="text-primary font-semibold hover:underline"
                >
                  {row.srfReference || "—"}
                </Link>
              </td>
              <td className="px-3 py-2 min-w-[220px] whitespace-normal">
                {row.description || "—"}
              </td>
              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                {money(row.quotationValue)}
              </td>
              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                {money(row.poValue)}
              </td>
              <td className="px-3 py-2 whitespace-nowrap">
                {row.cancelled ? "Cancelled" : row.srfSubmission || "—"}
              </td>
              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                {money(row.invoiceAmount)}
              </td>
              <td className="px-3 py-2 whitespace-nowrap">
                {row.paymentStatus || "—"}
              </td>
            </tr>
          ))}
        </tbody>
        {pendingToSc && (
          <tfoot className="border-t bg-muted font-semibold">
            <tr>
              <th scope="row" className="px-3 py-2 text-left whitespace-nowrap">
                Total SRFs: {rows.length.toLocaleString("en-MY")}
              </th>
              <td colSpan={4} />
              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                {money(invoiceTotal)}
              </td>
              <td />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

/** Mirrors the dashboard's own filter summary line. */
function filterSummary(params: URLSearchParams): string | null {
  const parts: string[] = [];
  if (params.get("activeOnly") === "true") parts.push("active contracts only");
  const section = params.get("sectionName");
  const from = params.get("fromDate");
  const to = params.get("toDate");
  if (params.get("contractId")) parts.push("one contract");
  if (section) parts.push(`Sub Contract: ${section}`);
  if (from || to) parts.push(`${from || "…"} to ${to || "…"}`);
  return parts.length ? parts.join(" · ") : null;
}

function DashboardSrfDrilldownContent({
  bucket,
  searchString,
  embedded = false,
}: {
  bucket: string;
  searchString: string;
  embedded?: boolean;
}) {
  const [, navigate] = useLocation();
  const Title = embedded ? DialogTitle : "h1";
  const Description = embedded ? DialogDescription : "p";

  const search = useMemo(
    () => new URLSearchParams(searchString),
    [searchString],
  );

  const query = useQuery<DrilldownResponse>({
    queryKey: ["dashboard", "drilldown", bucket, searchString],
    queryFn: async () => {
      const qs = new URLSearchParams(search);
      qs.set("bucket", bucket);
      const res = await fetch(`/api/dashboard/commercial-summary/srfs?${qs}`);
      if (!res.ok) {
        let message = `Request failed (${res.status})`;
        try {
          const body = await res.json();
          if (body?.error) message = body.error;
        } catch {
          // not JSON — keep the status message
        }
        throw new Error(message);
      }
      return res.json();
    },
  });

  const rows = query.data?.rows ?? [];

  // The list's Section dropdown is normally fed by one contract's registered
  // sections. Across contracts there is no single such list, so it is the
  // union of what the rows in view actually carry.
  const sections = useMemo(() => {
    const names = new Set<string>();
    for (const r of rows) {
      const name = (r as { section?: string | null }).section?.trim();
      if (name) names.add(name);
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const summary = filterSummary(search);

  return (
    <div className="p-6 space-y-4">
      <div>
        {!embedded && (
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Dashboard
          </Link>
        )}
        <div className="flex items-center justify-between gap-4 mt-1 pr-6">
          <div>
            <Title className="text-2xl font-semibold flex items-center gap-2">
              <Layers className="h-5 w-5" />
              {query.data?.label ?? "SRF drill-down"}
              {query.data && (
                <Badge variant="secondary">{query.data.count}</Badge>
              )}
            </Title>
            <Description className="text-muted-foreground text-sm">
              Every SRF counted by this card
              {summary ? `, filtered by ${summary}` : ""}. Click a row's SRF
              reference to open it.
            </Description>
          </div>
          {!embedded && (
            <Button variant="outline" onClick={() => navigate("/dashboard")}>
              Back to dashboard
            </Button>
          )}
        </div>
      </div>

      {query.isLoading ? (
        <div className="text-muted-foreground py-12 text-center">Loading…</div>
      ) : query.error ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
          {query.error instanceof Error
            ? query.error.message
            : "Could not load the records behind this card."}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-lg border p-12 text-center text-muted-foreground">
          No SRFs in this bucket under the current filters.
        </div>
      ) : embedded ? (
        <DrilldownTable rows={rows} pendingToSc={bucket === "pendingToSc"} />
      ) : (
        <SrfList
          records={rows}
          sections={sections}
          showParentContract
          // Opening a row goes to its parent contract's workspace — an SRF is
          // always edited in the context of the contract it belongs to. A
          // master contract row opens itself.
          onRowClick={(rowId) => {
            const row = rows.find((r) => r.id === rowId);
            const target = row?.parentContractId ?? rowId;
            navigate(`/contracts/${target}`);
          }}
          onSaved={() => query.refetch()}
        />
      )}
    </div>
  );
}

export function DashboardSrfDrilldownDialog({
  drilldown,
  onClose,
}: {
  drilldown: { bucket: string; searchString: string } | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={drilldown !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="w-[96vw] max-w-[96vw] max-h-[90vh] overflow-auto p-0">
        <ClassicStyle>
          {drilldown && (
            <DashboardSrfDrilldownContent {...drilldown} embedded />
          )}
        </ClassicStyle>
      </DialogContent>
    </Dialog>
  );
}

function DashboardSrfDrilldownPage() {
  const params = useParams();
  const searchString = useSearch();
  return (
    <DashboardSrfDrilldownContent
      bucket={typeof params.bucket === "string" ? params.bucket : ""}
      searchString={searchString}
    />
  );
}

/** Kept on its pre-refresh look — see ClassicStyle. */
export default function DashboardSrfDrilldown() {
  return (
    <ClassicStyle>
      <DashboardSrfDrilldownPage />
    </ClassicStyle>
  );
}
