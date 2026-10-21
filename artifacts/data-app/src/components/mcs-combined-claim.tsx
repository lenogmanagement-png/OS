import { Calculator } from "lucide-react";
import type { McsPeriodClaim } from "@/components/mcs-editor";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const money = (value: number) =>
  `RM ${value.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function McsCombinedClaim({
  periods,
}: {
  periods: { key: string; label: string; claim?: McsPeriodClaim }[];
}) {
  const total =
    periods.reduce(
      (sum, period) => sum + Math.round((period.claim?.total ?? 0) * 100),
      0,
    ) / 100;
  const costs = periods.filter((period) => period.claim?.cost != null);
  let workerNumber = 0;
  const hasRows = periods.some((period) => period.claim?.rows.length);
  return (
    <div
      className="rounded-lg border bg-card p-4 space-y-3"
      data-mcs-combined-claim
    >
      <h3 className="flex items-center gap-2 font-semibold text-sm">
        <Calculator className="h-4 w-4 text-primary" />
        Final Claim
      </h3>
      <p className="text-xs text-muted-foreground">
        Combined automatically from all MCS date ranges.
      </p>
      {periods
        .filter((period) => period.claim?.error)
        .map((period) => (
          <p key={period.key} className="text-sm text-destructive" role="alert">
            {period.label}: {period.claim?.error}
          </p>
        ))}
      <div className="overflow-auto">
        <table className="w-full text-xs border border-border">
          <thead className="bg-primary/10">
            <tr>
              {[
                "No",
                "Date Range",
                "Worker Name",
                "SoR Position",
                "Line Item",
                "Line Item Rate",
                "Count / Hours",
                "Value",
              ].map((label) => (
                <th
                  key={label}
                  className="border px-2 py-2 text-left whitespace-nowrap"
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {!hasRows && (
              <tr>
                <td
                  colSpan={8}
                  className="border p-4 text-center text-muted-foreground"
                >
                  Add named workers and register their SoR rates to compute the
                  claim.
                </td>
              </tr>
            )}
            {periods.flatMap(
              (period) =>
                period.claim?.rows.flatMap((row) => {
                  const claim = period.claim!;
                  const number = ++workerNumber;
                  const lines = row.visibleSubRows.length
                    ? row.visibleSubRows
                    : [null];
                  return lines.map((line, index) => (
                    <tr
                      key={`${period.key}:${row.idx}:${line?.key ?? "unmapped"}`}
                      className="border-b"
                    >
                      {index === 0 && (
                        <>
                          <td
                            rowSpan={lines.length}
                            className="border px-2 py-1 align-middle text-center"
                          >
                            {number}
                          </td>
                          <td
                            rowSpan={lines.length}
                            className="border px-2 py-1 align-middle whitespace-nowrap"
                          >
                            {period.label}
                          </td>
                          <td
                            rowSpan={lines.length}
                            className="border px-2 py-1 align-middle whitespace-nowrap font-medium"
                          >
                            {row.workerName}
                          </td>
                          <td
                            rowSpan={lines.length}
                            className="border px-2 py-1 align-middle"
                          >
                            <Select
                              value={row.selectValue}
                              disabled={claim.readOnly}
                              onValueChange={(value) =>
                                claim.setSor(row.idx, value)
                              }
                            >
                              <SelectTrigger className="h-7 w-48 text-xs">
                                <SelectValue placeholder="Auto (by position)" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="auto">
                                  Auto (by position)
                                  {row.autoName
                                    ? ` → ${row.autoName}`
                                    : " → no match"}
                                </SelectItem>
                                {claim.options.map((option) => (
                                  <SelectItem
                                    key={option.id}
                                    value={String(option.id)}
                                  >
                                    {option.itemDescription}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </td>
                        </>
                      )}
                      <td className="border px-2 py-1">
                        {line?.label ?? "No SoR rates mapped"}
                        {line?.unassigned && (
                          <span className="block text-[10px] text-muted-foreground">
                            Not assigned
                          </span>
                        )}
                        {claim.isSamur && line?.durationUnit === "Month" && (
                          <span className="block text-[10px] text-muted-foreground">
                            Assign 1 per pax
                          </span>
                        )}
                      </td>
                      <td className="border px-2 py-1 text-right whitespace-nowrap">
                        {line ? money(line.rateNum) : "—"}
                      </td>
                      <td className="border px-2 py-1 text-right">
                        {line ? (
                          <input
                            aria-label={`${row.workerName} ${line.label} ${period.label} count`}
                            type="number"
                            min="0"
                            step="0.01"
                            className="w-20 rounded bg-transparent px-1 py-1 text-right outline-none focus:bg-primary/10"
                            value={line.count}
                            disabled={claim.readOnly}
                            readOnly={claim.isSamur}
                            title={claim.isSamur && line.durationUnit === "Month" ? "Assign 1 per pax" : undefined}
                            onChange={(event) =>
                              claim.setQuantity(
                                line.key,
                                Number(event.target.value) || 0,
                              )
                            }
                          />
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="border px-2 py-1 text-right font-medium whitespace-nowrap">
                        {line ? money(line.value) : "—"}
                      </td>
                    </tr>
                  ));
                }) ?? [],
            )}
          </tbody>
          <tfoot className="bg-primary/10 font-bold">
            <tr>
              <td colSpan={7} className="border px-2 py-2 text-right">
                FINAL CLAIM AMOUNT
              </td>
              <td
                className="border px-2 py-2 text-right text-primary whitespace-nowrap"
                data-mcs-combined-total
              >
                {money(total)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      {costs.length > 0 && (
        <p className="text-xs text-right">
          Total Cost:{" "}
          <strong>
            {money(
              costs.reduce(
                (sum, period) =>
                  sum + Math.round((period.claim?.cost ?? 0) * 100),
                0,
              ) / 100,
            )}
          </strong>
        </p>
      )}
    </div>
  );
}
