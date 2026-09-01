import { Fragment } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";

type MonthCell = { otHours: number; otCost: number; totalCost: number };
type WorkerRow = { name: string; byMonth: Record<string, MonthCell> };
type UtilisationData = { months: string[]; workers: WorkerRow[] };

async function fetchUtilisation(contractId: number): Promise<UtilisationData> {
  const res = await fetch(`/api/contracts/${contractId}/manpower-utilisation`, {
    credentials: "include",
  });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json();
}

const num = (n: number) =>
  n.toLocaleString("en-MY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

function monthLabel(ym: string): string {
  const [y, m] = ym.split("-");
  const d = new Date(Number(y), Number(m) - 1, 1);
  return d.toLocaleDateString("en-MY", { month: "short", year: "numeric" });
}

export function ManpowerUtilisationTable({
  contractId,
}: {
  contractId: number;
}) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["manpower-utilisation", contractId],
    queryFn: () => fetchUtilisation(contractId),
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading…
      </div>
    );
  }
  if (error) {
    return (
      <div className="py-16 text-center text-sm text-destructive">
        Failed to load utilisation data.
      </div>
    );
  }
  if (!data || data.months.length === 0) {
    return (
      <div className="py-16 text-center text-sm text-muted-foreground">
        No finalised invoices on Monthly Manpower SRFs yet — this report only
        counts claims after the invoice is finalised.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold">Manpower Utilisation</h3>
        <p className="text-xs text-muted-foreground">
          OT hours and cost, plus total claimed cost, per worker per month —
          Monthly Manpower SRFs only, based on finalised invoice claims. OT
          hours are read from the claim itself wherever the line is billed in
          hours. A line billed on a monthly rate carries no hours to read, and
          only those are back-calculated from the claimed amount over that
          worker's OT rate (Basic Salary ÷ 26 ÷ 8, ×1.5 for Normal OT or ×2.0
          for Sun/PH OT).
        </p>
      </div>

      <div className="border rounded-lg overflow-x-auto">
        <table className="text-xs border-collapse">
          <thead className="bg-muted/50">
            <tr>
              <th
                rowSpan={2}
                className="sticky left-0 bg-muted/50 text-left px-3 py-2 font-medium text-muted-foreground border-b border-r border-border min-w-[160px]"
              >
                Worker
              </th>
              {data.months.map((m) => (
                <th
                  key={m}
                  colSpan={3}
                  className="text-center px-2 py-1.5 font-semibold text-muted-foreground border-b border-l border-border"
                >
                  {monthLabel(m)}
                </th>
              ))}
            </tr>
            <tr>
              {data.months.map((m) => (
                <Fragment key={m}>
                  <th className="text-right px-2 py-1.5 font-medium text-muted-foreground border-b border-l border-border min-w-[80px]">
                    OT Hrs
                  </th>
                  <th className="text-right px-2 py-1.5 font-medium text-muted-foreground border-b border-border min-w-[90px]">
                    OT Cost
                  </th>
                  <th className="text-right px-2 py-1.5 font-medium text-muted-foreground border-b border-border min-w-[100px]">
                    Total Cost
                  </th>
                </Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.workers.map((w) => (
              <tr key={w.name} className="border-t border-border">
                <td className="sticky left-0 bg-card px-3 py-1.5 font-medium border-r border-border">
                  {w.name}
                </td>
                {data.months.map((m) => {
                  const cell = w.byMonth[m];
                  return (
                    <Fragment key={m}>
                      <td className="text-right px-2 py-1.5 tabular-nums border-l border-border">
                        {cell ? num(cell.otHours) : "—"}
                      </td>
                      <td className="text-right px-2 py-1.5 tabular-nums">
                        {cell ? num(cell.otCost) : "—"}
                      </td>
                      <td className="text-right px-2 py-1.5 tabular-nums font-medium">
                        {cell ? num(cell.totalCost) : "—"}
                      </td>
                    </Fragment>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
