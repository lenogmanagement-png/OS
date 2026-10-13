import { usesCustomSor } from "@/lib/sor-types";
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { useQuery, useQueries } from "@tanstack/react-query";
import { ArrowLeft, Eye, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AccrualTable } from "@/components/accrual-table";
import { ManpowerUtilisationTable } from "@/components/manpower-utilisation-table";
import ContractAnalysis from "@/components/contract-analysis";
import {
  contractLifecycleStatus,
  CONTRACT_STATUS_COLORS,
} from "@/lib/contract-status";

/**
 * Read-only viewer for everything held under every contract — the same tabs
 * the contract workspace has, but as data rather than as editors.
 *
 * Two things make this different from just opening each contract in turn,
 * and both are the point of it existing:
 *
 *  1. It never joins a contract's realtime room, so it never takes the
 *     whole-record editing lock. A super admin can read any contract here
 *     while the people who own it carry on working in it — opening the real
 *     workspace would lock them out and announce itself.
 *  2. Nothing here writes. Every request is a GET, there is no form, no
 *     inline cell, no mutation and no delete, so looking cannot change what
 *     is being looked at.
 *
 * Each tab carries its own contract filter rather than the page having one,
 * so you can leave the SoR tab on one contract while reading another one's
 * SRFs. Three tabs reuse the workspace's own display-only components
 * (Accrual, Utilisation, Analysis) — those are per-contract by construction,
 * so they ask for a single contract instead of offering "All".
 */

type Contract = {
  id: number;
  ctrNumber: string | null;
  srfReference: string | null;
  description: string | null;
  client: string | null;
  plant: string | null;
  section: string | null;
  sorType: string | null;
  contractStartDate: string | null;
  contractEndDate: string | null;
  poValue: number | null;
  invoiceAmount: number | null;
  profit: number | null;
  margin: number | null;
  acv?: number | null;
  acvTopups?: { amount: number; date: string; note: string | null }[] | null;
  paymentStatus: string | null;
  allSrfsClosed?: boolean;
  srfOngoing?: number;
  srfPendingToClose?: number;
  srfPendingToSc?: number;
  parentContractId?: number | null;
  [key: string]: unknown;
};

const ALL = "all";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "srf", label: "SRF List" },
  { id: "planner", label: "Manpower Planner" },
  { id: "manpower", label: "Active Manpower" },
  { id: "sor", label: "Schedule of Rate" },
  { id: "transmittal", label: "Transmittal" },
  { id: "accrual", label: "Accrual" },
  { id: "utilisation", label: "Manpower Utilisation" },
  { id: "analysis", label: "Analysis" },
] as const;
type TabId = (typeof TABS)[number]["id"];

// Tabs backed by a workspace component that reads one contract at a time.
const SINGLE_CONTRACT_TABS = new Set<TabId>([
  "accrual",
  "utilisation",
  "analysis",
]);

const MYR = (n: unknown) =>
  typeof n === "number"
    ? "RM " +
      n.toLocaleString("en-MY", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    : "—";

const PCT = (n: unknown) =>
  typeof n === "number" ? (n * 100).toFixed(1) + "%" : "—";

/* ── Value rendering ──────────────────────────────────────────────────
   The per-tab tables build their columns from whatever the API actually
   returns rather than from a hand-written list, because the point of this
   page is to show what is in there — including a field someone added last
   month that no hand-written list would know about yet. ─────────────── */
function cellText(v: unknown): string {
  if (v == null || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") return v.toLocaleString("en-MY");
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function isEmptyish(v: unknown): boolean {
  if (v == null || v === "") return true;
  if (Array.isArray(v)) return v.length === 0;
  return false;
}

/** Columns present in at least one row, in first-seen order. */
function deriveColumns(rows: Record<string, unknown>[]): string[] {
  const seen: string[] = [];
  const known = new Set<string>();
  for (const row of rows) {
    for (const k of Object.keys(row)) {
      if (known.has(k)) continue;
      known.add(k);
      seen.push(k);
    }
  }
  // A column nothing has a value in is noise on a page whose whole job is
  // showing what is filled in.
  return seen.filter((k) => rows.some((r) => !isEmptyish(r[k])));
}

const LABEL_OVERRIDES: Record<string, string> = {
  id: "ID",
  ctrNumber: "CTR No.",
  srfReference: "SRF Ref",
  nric: "NRIC",
  sorItemId: "SoR Item ID",
  poNo: "PO No.",
  poValue: "PO Value",
};

function humanLabel(key: string): string {
  if (LABEL_OVERRIDES[key]) return LABEL_OVERRIDES[key];
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/^./, (c) => c.toUpperCase());
}

function DataTable({
  rows,
  empty,
}: {
  rows: Record<string, unknown>[];
  empty: string;
}) {
  const columns = useMemo(() => deriveColumns(rows), [rows]);
  if (rows.length === 0)
    return (
      <div className="p-10 text-center text-sm text-muted-foreground">
        {empty}
      </div>
    );
  return (
    <div className="overflow-auto max-h-[70vh]">
      <table className="text-[11px] whitespace-nowrap border-collapse w-full">
        <thead className="sticky top-0 z-10 bg-muted">
          <tr className="border-b border-border">
            {columns.map((c) => (
              <th
                key={c}
                className="text-left px-2 py-2 font-semibold text-muted-foreground border-r border-border/60"
              >
                {humanLabel(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={i}
              className={`border-b border-border/60 hover:bg-muted/20 ${i % 2 === 1 ? "bg-muted/25" : ""}`}
            >
              {columns.map((c) => {
                const text = cellText(r[c]);
                return (
                  <td
                    key={c}
                    title={text}
                    className="px-2 py-1.5 border-r border-border/60 max-w-[280px] truncate"
                  >
                    {text}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ── Per-tab contract filter ──────────────────────────────────────── */
function ContractFilter({
  contracts,
  value,
  onChange,
  allowAll,
  loadedCount,
}: {
  contracts: Contract[];
  value: string;
  onChange: (v: string) => void;
  allowAll: boolean;
  loadedCount?: number;
}) {
  const [search, setSearch] = useState("");
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return contracts;
    return contracts.filter((c) =>
      `${c.ctrNumber ?? ""} ${c.srfReference ?? ""} ${c.description ?? ""} ${c.client ?? ""}`
        .toLowerCase()
        .includes(q),
    );
  }, [contracts, search]);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-medium text-muted-foreground">
        Contract
      </span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="h-8 text-xs w-[380px] max-w-full">
          <SelectValue placeholder="Pick a contract" />
        </SelectTrigger>
        <SelectContent className="max-h-[360px]">
          <div className="p-1.5 sticky top-0 bg-popover z-10">
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
                placeholder="Search contracts…"
                className="pl-6 h-7 text-xs"
              />
            </div>
          </div>
          {allowAll && <SelectItem value={ALL}>All contracts</SelectItem>}
          {shown.map((c) => (
            <SelectItem key={c.id} value={String(c.id)}>
              {c.ctrNumber || `ID ${c.id}`}
              {c.description ? ` — ${c.description.slice(0, 60)}` : ""}
            </SelectItem>
          ))}
          {shown.length === 0 && (
            <div className="px-2 py-3 text-xs text-center text-muted-foreground">
              No matches.
            </div>
          )}
        </SelectContent>
      </Select>
      {!allowAll && (
        <span className="text-[11px] text-muted-foreground">
          One contract at a time — this view is built per contract.
        </span>
      )}
      {value === ALL && loadedCount != null && (
        <span className="text-[11px] text-muted-foreground">
          {loadedCount} contract{loadedCount === 1 ? "" : "s"} loaded
        </span>
      )}
    </div>
  );
}

/**
 * Loads one contract-scoped endpoint for every contract in scope. One
 * contract selected is just the one-element case, so both modes take the
 * same path; React Query caches per contract, so switching back and forth
 * between contracts doesn't refetch.
 */
function useScopedRows(
  path: string,
  contracts: Contract[],
  selection: string,
): { rows: Record<string, unknown>[]; loading: boolean; error: string | null } {
  const ids = useMemo(
    () =>
      selection === ALL
        ? contracts.map((c) => c.id)
        : contracts
            .filter((c) => String(c.id) === selection)
            .map((c) => c.id),
    [contracts, selection],
  );
  const nameById = useMemo(() => {
    const m = new Map<number, string>();
    for (const c of contracts) m.set(c.id, c.ctrNumber || `ID ${c.id}`);
    return m;
  }, [contracts]);

  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: ["contract-viewer", path, id],
      queryFn: async () => {
        const r = await fetch(`/api/contracts/${id}/${path}`);
        if (!r.ok) throw new Error(`Request failed (${r.status})`);
        const body = await r.json();
        return Array.isArray(body) ? body : [];
      },
    })),
  });

  const loading = results.some((r) => r.isLoading);
  const failed = results.find((r) => r.error);
  const rows = useMemo(() => {
    const out: Record<string, unknown>[] = [];
    results.forEach((res, i) => {
      const id = ids[i];
      for (const row of (res.data ?? []) as Record<string, unknown>[]) {
        // Which contract a row came from is the first thing you need when
        // several are on screen, and the last thing that's in the row.
        out.push({ contract: nameById.get(id) ?? id, ...row });
      }
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results.map((r) => r.dataUpdatedAt).join(","), ids.join(","), nameById]);

  return {
    rows,
    loading,
    error: failed?.error instanceof Error ? failed.error.message : null,
  };
}

function TabShell({
  children,
  loading,
  error,
}: {
  children: ReactNode;
  loading?: boolean;
  error?: string | null;
}) {
  if (error)
    return (
      <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
        {error}
      </div>
    );
  if (loading)
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading…
      </div>
    );
  return <>{children}</>;
}

/* ── Overview ─────────────────────────────────────────────────────── */
function OverviewTab({
  contracts,
  selection,
}: {
  contracts: Contract[];
  selection: string;
}) {
  if (selection !== ALL) {
    const c = contracts.find((x) => String(x.id) === selection);
    if (!c)
      return (
        <div className="p-10 text-center text-sm text-muted-foreground">
          Pick a contract.
        </div>
      );
    // Every stored field, not a curated subset — "what is actually in this
    // record" is the question this page exists to answer.
    const entries = Object.entries(c).filter(([, v]) => typeof v !== "object");
    const complex = Object.entries(c).filter(
      ([, v]) => typeof v === "object" && v !== null,
    );
    return (
      <div className="space-y-4">
        <div className="bg-card border rounded-lg p-4">
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-x-6 gap-y-3">
            {entries.map(([k, v]) => (
              <div key={k} className="min-w-0">
                <p className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">
                  {humanLabel(k)}
                </p>
                <p className="text-xs truncate" title={cellText(v)}>
                  {cellText(v)}
                </p>
              </div>
            ))}
          </div>
        </div>
        {complex.length > 0 && (
          <div className="bg-card border rounded-lg p-4 space-y-3">
            <p className="text-xs font-semibold">Structured fields</p>
            {complex.map(([k, v]) => (
              <details key={k} className="text-xs">
                <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                  {humanLabel(k)}
                  {Array.isArray(v) ? ` (${v.length})` : ""}
                </summary>
                <pre className="mt-1 p-2 rounded bg-muted/50 overflow-auto max-h-64 text-[10px]">
                  {JSON.stringify(v, null, 2)}
                </pre>
              </details>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="bg-card border rounded-lg overflow-hidden">
      <div className="overflow-auto max-h-[70vh]">
        <table className="text-[11px] whitespace-nowrap border-collapse w-full">
          <thead className="sticky top-0 z-10 bg-muted">
            <tr className="border-b border-border [&_th]:text-left [&_th]:px-2 [&_th]:py-2 [&_th]:font-semibold [&_th]:text-muted-foreground">
              <th>CTR No.</th>
              <th>Status</th>
              <th>Description</th>
              <th>Client</th>
              <th>Plant</th>
              <th>SoR Type</th>
              <th>Start</th>
              <th>End</th>
              <th className="text-right">PO Value</th>
              <th className="text-right">Invoiced</th>
              <th className="text-right">Profit</th>
              <th className="text-right">Margin</th>
              <th className="text-right">Ongoing</th>
              <th className="text-right">Pending Close</th>
              <th className="text-right">Pending SC</th>
            </tr>
          </thead>
          <tbody>
            {contracts.map((c, i) => {
              const lifecycle = contractLifecycleStatus(
                c,
                c.allSrfsClosed ?? null,
              );
              return (
                <tr
                  key={c.id}
                  className={`border-b border-border/60 hover:bg-muted/20 ${i % 2 === 1 ? "bg-muted/25" : ""} [&_td]:px-2 [&_td]:py-1.5`}
                >
                  <td className="font-semibold">{c.ctrNumber || `ID ${c.id}`}</td>
                  <td>
                    <span
                      className={`text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border ${CONTRACT_STATUS_COLORS[lifecycle]}`}
                    >
                      {lifecycle}
                    </span>
                  </td>
                  <td className="max-w-[320px] truncate" title={c.description ?? ""}>
                    {c.description || "—"}
                  </td>
                  <td>{c.client || "—"}</td>
                  <td>{c.plant || "—"}</td>
                  <td>{c.sorType || "—"}</td>
                  <td className="tabular-nums">{c.contractStartDate || "—"}</td>
                  <td className="tabular-nums">{c.contractEndDate || "—"}</td>
                  <td className="text-right tabular-nums">{MYR(c.poValue)}</td>
                  <td className="text-right tabular-nums">
                    {MYR(c.invoiceAmount)}
                  </td>
                  <td className="text-right tabular-nums">{MYR(c.profit)}</td>
                  <td className="text-right tabular-nums">{PCT(c.margin)}</td>
                  <td className="text-right tabular-nums">{c.srfOngoing ?? "—"}</td>
                  <td className="text-right tabular-nums">
                    {c.srfPendingToClose ?? "—"}
                  </td>
                  <td className="text-right tabular-nums">
                    {c.srfPendingToSc ?? "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ── SRF List ─────────────────────────────────────────────────────── */
function SrfTab({
  contracts,
  selection,
}: {
  contracts: Contract[];
  selection: string;
}) {
  // Every SRF in one request when nothing is narrowed down — the dashboard
  // already has that query, and it beats one request per contract.
  const all = useQuery<{
    rows: (Record<string, unknown> & { parentContractName?: string | null })[];
  }>({
    queryKey: ["contract-viewer", "srfs", "all"],
    queryFn: async () => {
      const r = await fetch(
        "/api/dashboard/commercial-summary/srfs?bucket=srfReceived",
      );
      if (!r.ok) throw new Error(`Request failed (${r.status})`);
      return r.json();
    },
    enabled: selection === ALL,
  });
  const one = useScopedRows("children", contracts, selection);

  if (selection === ALL) {
    const rows = (all.data?.rows ?? []).map((r) => ({
      contract: r.parentContractName ?? "—",
      ...r,
    }));
    return (
      <TabShell
        loading={all.isLoading}
        error={all.error instanceof Error ? all.error.message : null}
      >
        <div className="bg-card border rounded-lg overflow-hidden">
          <DataTable rows={rows} empty="No SRF records." />
        </div>
      </TabShell>
    );
  }
  return (
    <TabShell loading={one.loading} error={one.error}>
      <div className="bg-card border rounded-lg overflow-hidden">
        <DataTable rows={one.rows} empty="No SRF records under this contract." />
      </div>
    </TabShell>
  );
}

/* ── Endpoint-backed tabs ─────────────────────────────────────────── */
function EndpointTab({
  path,
  contracts,
  selection,
  empty,
}: {
  path: string;
  contracts: Contract[];
  selection: string;
  empty: string;
}) {
  const { rows, loading, error } = useScopedRows(path, contracts, selection);
  return (
    <TabShell loading={loading} error={error}>
      <div className="bg-card border rounded-lg overflow-hidden">
        <DataTable rows={rows} empty={empty} />
      </div>
    </TabShell>
  );
}

/** Schedule of Rate lives in three different tables depending on the type. */
function SorTab({
  contracts,
  selection,
}: {
  contracts: Contract[];
  selection: string;
}) {
  const picked = contracts.find((c) => String(c.id) === selection);
  const path =
    picked?.sorType === "Support Services SoR"
      ? "support-services-sor"
      : usesCustomSor(picked?.sorType)
        ? "direct-sor"
        : "sor";
  const { rows, loading, error } = useScopedRows(path, contracts, selection);
  return (
    <TabShell loading={loading} error={error}>
      {selection === ALL ? (
        <div className="rounded-lg border p-4 text-sm text-muted-foreground">
          Pick a contract — a contract's rates live in a different table
          depending on its SoR type (Fixed, Support Services, Direct, Samur), so
          there is no single list to show across all of them.
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            SoR type: <strong>{picked?.sorType || "Fixed SoR"}</strong>
          </p>
          <div className="bg-card border rounded-lg overflow-hidden">
            <DataTable rows={rows} empty="No rates registered." />
          </div>
        </div>
      )}
    </TabShell>
  );
}

/* ── Tabs that reuse the workspace's own display components ───────── */
function PerContractComponentTab({
  tab,
  contract,
}: {
  tab: TabId;
  contract: Contract | undefined;
}) {
  const children = useQuery<Record<string, unknown>[]>({
    queryKey: ["contract-viewer", "children", contract?.id],
    queryFn: async () => {
      const r = await fetch(`/api/contracts/${contract!.id}/children`);
      if (!r.ok) throw new Error(`Request failed (${r.status})`);
      return r.json();
    },
    enabled: !!contract && tab !== "utilisation",
  });

  if (!contract)
    return (
      <div className="p-10 text-center text-sm text-muted-foreground">
        Pick a contract to view this.
      </div>
    );
  if (tab === "utilisation")
    return (
      <div className="bg-card border rounded-lg overflow-hidden">
        <ManpowerUtilisationTable contractId={contract.id} />
      </div>
    );
  return (
    <TabShell
      loading={children.isLoading}
      error={children.error instanceof Error ? children.error.message : null}
    >
      {tab === "accrual" ? (
        <AccrualTable
          records={(children.data ?? []) as Parameters<typeof AccrualTable>[0]["records"]}
          sorType={contract.sorType}
          ctrNumber={contract.ctrNumber || String(contract.id)}
        />
      ) : (
        <ContractAnalysis
          records={children.data ?? []}
          contractId={contract.id}
          acv={contract.acv ?? null}
          acvTopups={contract.acvTopups ?? null}
        />
      )}
    </TabShell>
  );
}

/* ── Page ─────────────────────────────────────────────────────────── */
export default function ContractDataViewer() {
  const [tab, setTab] = useState<TabId>("overview");
  // One filter per tab, so moving between tabs doesn't reset where you were.
  const [filters, setFilters] = useState<Record<string, string>>({});

  const contractsQuery = useQuery<Contract[]>({
    queryKey: ["contracts", "parents"],
    queryFn: async () => {
      const r = await fetch("/api/contracts");
      if (!r.ok) throw new Error(`Request failed (${r.status})`);
      return r.json();
    },
  });

  const contracts = useMemo(
    () =>
      (contractsQuery.data ?? [])
        .filter((c) => !c.parentContractId)
        .sort((a, b) =>
          (a.ctrNumber || "").localeCompare(b.ctrNumber || "", undefined, {
            numeric: true,
          }),
        ),
    [contractsQuery.data],
  );

  const allowAll = !SINGLE_CONTRACT_TABS.has(tab) && tab !== "sor";
  const selection =
    filters[tab] ??
    (allowAll ? ALL : contracts.length > 0 ? String(contracts[0].id) : "");
  const setSelection = (v: string) =>
    setFilters((prev) => ({ ...prev, [tab]: v }));
  const picked = contracts.find((c) => String(c.id) === selection);

  return (
    <div className="p-6 space-y-4 max-w-[1800px] mx-auto">
      <div>
        <Link
          href="/contracts"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Contract Record
        </Link>
        <div className="flex items-start justify-between gap-4 mt-1">
          <div>
            <h1 className="text-2xl font-semibold flex items-center gap-2">
              <Eye className="h-5 w-5" />
              All Contract Data
            </h1>
            <p className="text-muted-foreground text-sm">
              Every tab of every contract, read-only.{" "}
              {contractsQuery.isLoading
                ? "Loading…"
                : `${contracts.length} contract${contracts.length === 1 ? "" : "s"}.`}
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-amber-500/40 bg-amber-50 dark:bg-amber-400/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
        Read-only. Nothing here saves, and unlike opening a contract normally,
        looking at one from this page does not lock it or notify whoever is
        working on it.
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-border">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-t-md border-b-2 transition-colors ${
              tab === t.id
                ? "border-primary text-primary bg-primary/5"
                : "border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/50"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <ContractFilter
        contracts={contracts}
        value={selection}
        onChange={setSelection}
        allowAll={allowAll}
        loadedCount={selection === ALL ? contracts.length : undefined}
      />

      {contractsQuery.isLoading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading contracts…
        </div>
      ) : contractsQuery.error ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
          {contractsQuery.error instanceof Error
            ? contractsQuery.error.message
            : "Could not load contracts."}
          <Button
            size="sm"
            variant="outline"
            className="ml-3 h-7 text-xs"
            onClick={() => contractsQuery.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : tab === "overview" ? (
        <OverviewTab contracts={contracts} selection={selection} />
      ) : tab === "srf" ? (
        <SrfTab contracts={contracts} selection={selection} />
      ) : tab === "sor" ? (
        <SorTab contracts={contracts} selection={selection} />
      ) : tab === "planner" ? (
        <EndpointTab
          path="manpower-planner"
          contracts={contracts}
          selection={selection}
          empty="Nothing planned on this contract."
        />
      ) : tab === "manpower" ? (
        <EndpointTab
          path="manpower"
          contracts={contracts}
          selection={selection}
          empty="No manpower registered."
        />
      ) : tab === "transmittal" ? (
        <EndpointTab
          path="transmittals"
          contracts={contracts}
          selection={selection}
          empty="No transmittals issued."
        />
      ) : (
        <PerContractComponentTab tab={tab} contract={picked} />
      )}
    </div>
  );
}
