import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  McsPeriodEditor,
  type McsEditorProps,
  type McsPeriodClaim,
  type McsPeriodController,
} from "@/components/mcs-editor";
import { whenPrintAssetsReady, printArea } from "@/lib/print-utils";
import { useToast } from "@/hooks/use-toast";
import { McsCombinedClaim } from "@/components/mcs-combined-claim";
import {
  McsStageBox,
  useMcsStage,
  mcsStageKey,
} from "@/components/mcs-stage-box";
import { useQueryClient } from "@tanstack/react-query";
import { mcsRangeError } from "@/lib/mcs-periods";

type Period = {
  id: number;
  month: number;
  year: number;
  dateFrom: string | null;
  dateTo: string | null;
};
type Page = { key: string; period?: Period; added?: boolean };

export function McsPages(props: McsEditorProps & { contractId: number }) {
  // Stable page keys preserve unsaved rows when another date range is added.
  const [pages, setPages] = useState<Page[] | null>(null);
  const [printing, setPrinting] = useState(false);
  const [finalisingAll, setFinalisingAll] = useState(false);
  const [claims, setClaims] = useState<Record<string, McsPeriodClaim>>({});
  const controllers = useRef(new Map<string, McsPeriodController>());
  const queryClient = useQueryClient();
  const sharedWorkflow = Object.values(claims).some((claim) => claim.supported);
  const { data: stage } = useMcsStage(props.contractId, sharedWorkflow);
  const { toast } = useToast();
  const rootRef = useRef<HTMLDivElement>(null);
  const query = useQuery<Period[]>({
    queryKey: ["mcs-pages", props.contractId],
    queryFn: async () => {
      const response = await fetch(`/api/mcs?contractId=${props.contractId}`);
      const body = await response.json();
      if (!response.ok)
        throw new Error(body?.error || "Could not load MCS pages.");
      return body.sort(
        (a: Period, b: Period) =>
          a.year - b.year ||
          a.month - b.month ||
          (a.dateFrom ?? "").localeCompare(b.dateFrom ?? "") ||
          a.id - b.id,
      );
    },
  });
  useEffect(() => {
    if (pages !== null || !query.data) return;
    setPages(
      query.data.length
        ? query.data.map((period) => ({ key: `sheet-${period.id}`, period }))
        : [{ key: "draft" }],
    );
  }, [query.data, pages]);

  if (query.error && !pages)
    return (
      <div className="rounded-lg border p-4 text-sm space-y-2">
        <p>
          {query.error instanceof Error
            ? query.error.message
            : "Could not load MCS pages."}
        </p>
        <Button variant="outline" onClick={() => query.refetch()}>
          Try again
        </Button>
      </div>
    );
  if (!pages)
    return (
      <div className="flex gap-2 p-4 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading MCS pages…
      </div>
    );

  return (
    <div ref={rootRef} className="space-y-5">
      {pages.length > 1 && (
        <div className="flex items-center justify-between gap-3 print:hidden">
          <p className="text-sm text-muted-foreground">
            {pages.length} MCS date ranges. Each range keeps its own worker
            hours; the Final Claim and MCS stage combine all ranges.
          </p>
          <Button
            variant="outline"
            className="gap-2"
            disabled={printing}
            onClick={async () => {
              setPrinting(true);
              try {
                rootRef.current
                  ?.querySelectorAll<HTMLButtonElement>('[data-mcs-tab="mcs"]')
                  .forEach((tab) => tab.click());
                await new Promise<void>((resolve) =>
                  requestAnimationFrame(() =>
                    requestAnimationFrame(() => resolve()),
                  ),
                );
                const deadline = Date.now() + 15000;
                while (
                  rootRef.current?.querySelector('[data-mcs-loading="true"]')
                ) {
                  if (Date.now() > deadline)
                    throw new Error(
                      "Some MCS pages are still loading. Try printing again once they have loaded.",
                    );
                  await new Promise((resolve) => setTimeout(resolve, 50));
                }
                if (rootRef.current)
                  await whenPrintAssetsReady(rootRef.current);
                printArea("mcs", {
                  isolate: true,
                  all: true,
                  root: rootRef.current,
                  fileName: "MCS-All-Date-Ranges",
                });
              } catch (error) {
                toast({
                  title: "Couldn't print all pages",
                  description:
                    error instanceof Error
                      ? error.message
                      : "Please try again.",
                  variant: "destructive",
                });
              } finally {
                setPrinting(false);
              }
            }}
          >
            <Printer className="h-4 w-4" />
            Print All Date Ranges
          </Button>
        </div>
      )}
      {pages.map((page, index) => (
        <section key={page.key} className="mcs-period-page">
          {pages.length > 1 && (
            <h3 className="text-sm font-semibold mb-2 print:hidden">
              Date range {index + 1}
              {page.period
                ? ` · ${page.period.dateFrom ?? `${page.period.year}-${String(page.period.month).padStart(2, "0")}`} ${page.period.dateTo ? `– ${page.period.dateTo}` : ""}`
                : ""}
            </h3>
          )}
          <McsPeriodEditor
            {...props}
            sharedClaim
            batchBusy={finalisingAll}
            controllerRef={(controller) => {
              if (controller) controllers.current.set(page.key, controller);
              else controllers.current.delete(page.key);
            }}
            onClaimChange={(claim) =>
              setClaims((current) => ({ ...current, [page.key]: claim }))
            }
            initialSheetId={page.period?.id}
            migrateLegacyOcr={index === 0}
            initialMonth={page.period?.month ?? props.initialMonth}
            initialYear={page.period?.year ?? props.initialYear}
            initialDateFrom={page.period?.dateFrom}
            initialDateTo={page.period?.dateTo}
            defaultTab={
              page.added || pages.length > 1 ? "mcs" : props.defaultTab
            }
            onPeriodSaved={(period) =>
              setPages(
                (current) =>
                  current?.map((item) =>
                    item.key === page.key ? { ...item, period } : item,
                  ) ?? null,
              )
            }
            onPeriodCleared={() =>
              setPages((current) => {
                const remaining =
                  current?.filter((item) => item.key !== page.key) ?? [];
                return remaining.length ? remaining : [{ key: "draft" }];
              })
            }
            onAddDateRange={async (source, range) => {
              const error = mcsRangeError(range.dateFrom, range.dateTo);
              if (error) throw new Error(error);
              // Read current periods before creating one so repeated clicks cannot
              // accidentally create the same range twice in this SRF.
              const response = await fetch(
                `/api/mcs?contractId=${props.contractId}`,
              );
              if (!response.ok)
                throw new Error("Could not check the existing MCS dates.");
              const existing: Period[] = await response.json();
              if (
                existing.some((period) => {
                  const from =
                    period.dateFrom ??
                    `${period.year}-${String(period.month).padStart(2, "0")}-01`;
                  const to =
                    period.dateTo ??
                    `${period.year}-${String(period.month).padStart(2, "0")}-${new Date(period.year, period.month, 0).getDate()}`;
                  return from === range.dateFrom && to === range.dateTo;
                })
              )
                throw new Error(
                  "An MCS page already uses this date range. Use Add Page on that range for more workers.",
                );
              const created = await fetch("/api/mcs", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  contractId: props.contractId,
                  month: Number(range.dateFrom.slice(5, 7)),
                  year: Number(range.dateFrom.slice(0, 4)),
                  ...range,
                }),
              });
              const period = await created.json();
              if (!created.ok)
                throw new Error(period?.error || "Could not add the MCS page.");
              setPages((current) => [
                ...(current ?? []).map((item) =>
                  item.key === page.key ? { ...item, period: source } : item,
                ),
                { key: `sheet-${period.id}`, period, added: true },
              ]);
            }}
          />
        </section>
      ))}
      {sharedWorkflow && (
        <McsCombinedClaim
          periods={pages.map((page) => {
            const claim = claims[page.key];
            const period = page.period;
            const from = claim?.dateFrom ?? period?.dateFrom;
            const to = claim?.dateTo ?? period?.dateTo;
            return {
              key: page.key,
              claim,
              label:
                from && to
                  ? `${from} – ${to}`
                  : `${claim?.year ?? period?.year ?? ""}-${String(claim?.month ?? period?.month ?? "").padStart(2, "0")}`,
            };
          })}
        />
      )}
      {sharedWorkflow && stage && (
        <div data-mcs-shared-stage>
          <McsStageBox
            srfId={props.contractId}
            stage={stage}
            combined
            canFinalise={
              pages.every(
                (page) =>
                  claims[page.key] &&
                  !claims[page.key].loading &&
                  !claims[page.key].readOnly &&
                  !claims[page.key].error &&
                  claims[page.key].rows.every(
                    (row) => row.visibleSubRows.length > 0,
                  ),
              ) &&
              pages.some((page) =>
                claims[page.key]?.rows.some(
                  (row) => row.visibleSubRows.length > 0,
                ),
              )
            }
            finaliseHint="Check the combined Final Claim and all date-range pages before finalising. Every named worker needs mapped SoR rates."
            onFinalise={async () => {
              setFinalisingAll(true);
              try {
                // Save every range first. Any edit dirties its accepted snapshot,
                // so approval stays blocked until the entire combined claim succeeds.
                for (const page of pages) {
                  const controller = controllers.current.get(page.key);
                  if (!controller || !(await controller.save())) return false;
                }
                // Retire emptied ranges before accepting populated ones, so a
                // failed clear cannot leave an old amount in a finalised total.
                const acceptanceOrder = [...pages].sort(
                  (a, b) =>
                    Number((claims[a.key]?.rows.length ?? 0) > 0) -
                    Number((claims[b.key]?.rows.length ?? 0) > 0),
                );
                for (const page of acceptanceOrder) {
                  const controller = controllers.current.get(page.key);
                  if (!controller || !(await controller.accept())) return false;
                }
                await queryClient.invalidateQueries({
                  queryKey: mcsStageKey(props.contractId),
                });
                toast({
                  title: "Manpower Control Sheet finalised",
                  description:
                    "All date ranges and the combined Final Claim have been saved. Approve once to lock the complete MCS.",
                });
                return true;
              } finally {
                setFinalisingAll(false);
              }
            }}
            onRecord={(record) => props.onMcsStageChange?.(record)}
          />
        </div>
      )}
    </div>
  );
}

export default function MCSEditor(props: McsEditorProps) {
  return props.contractId ? (
    <McsPages key={props.contractId} {...props} contractId={props.contractId} />
  ) : (
    <McsPeriodEditor {...props} migrateLegacyOcr />
  );
}
