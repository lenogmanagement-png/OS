import { useMemo, useState } from "react";
import { Link } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Loader2, Plus, Trash2, TriangleAlert, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { useCanWrite } from "@/components/module-scope";
import {
  DateInputCell,
  EditableTextCell,
  ROW_TINTS,
  RegisterTable,
  STATUS_TONES,
  SelectCell,
  type RegisterCard,
  type RegisterColumn,
  type RegisterLegend,
} from "@/components/register-table";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/hr-payroll-api";
import { contractDisplayNames } from "@/lib/hr-manpower-database-api";
import {
  POTENTIAL_STEPS,
  STEP_DONE,
  STEP_LABELS,
  createPotentialManpower,
  deletePotentialManpower,
  listPotentialContracts,
  listPotentialManpower,
  potentialContractLabel,
  updatePotentialManpower,
  type PotentialChanges,
  type PotentialContract,
  type PotentialManpower,
  type PotentialStep,
} from "@/lib/hr-potential-manpower-api";

/**
 * Potential Manpower — people being brought on who are not on a contract yet,
 * and where each stands across the onboarding steps. Same table style as
 * the Overall Manpower Database (components/register-table), edited in place.
 *
 * Setting Confirmation to "Confirmed" is the onboarding: after a confirm step
 * that says exactly what will happen, the server adds them to their
 * contract's Active Manpower list, which is also what puts them in the
 * Overall Manpower Database. From then on the row is the record of how they
 * were brought on — its PIC and remark still change.
 */

const QUERY_KEY = ["hr-potential-manpower"];

/** Each status's fill — grey not started, yellow under way, green done, red stopped. */
const STATUS_TONE: Record<string, string> = {
  "Not Submitted": STATUS_TONES.gray,
  Pending: STATUS_TONES.gray,
  "Submitted to Client": STATUS_TONES.yellow,
  "Partially Submitted": STATUS_TONES.yellow,
  "Sent to Candidate": STATUS_TONES.yellow,
  Issued: STATUS_TONES.yellow,
  "In Progress": STATUS_TONES.yellow,
  Approved: STATUS_TONES.green,
  Complete: STATUS_TONES.green,
  Received: STATUS_TONES.green,
  Signed: STATUS_TONES.green,
  Completed: STATUS_TONES.green,
  Confirmed: STATUS_TONES.green,
  Rejected: STATUS_TONES.red,
  Declined: STATUS_TONES.red,
  Withdrawn: STATUS_TONES.red,
};
const toneOf = (v: string) => STATUS_TONE[v] ?? "";

const PREREQUISITES = Object.keys(STEP_DONE) as (keyof typeof STEP_DONE)[];

type Row = PotentialManpower & {
  /** The contract's description (its code if it has none) — what the Contract column shows. */
  contract: string;
  /** CTR number · plant · sub location — the Contract No. column and the tooltip. */
  contractCode: string;
  onboarded: boolean;
  /** The steps before Confirmation still short of done. */
  openSteps: string[];
};

function isReady(r: Row) {
  return r.confirmation === "Pending" && r.openSteps.length === 0;
}

const CARDS: RegisterCard<Row>[] = [
  {
    key: "progress",
    label: "In Progress",
    hint: "Not confirmed yet, with steps still open",
    accent: "bg-sky-400",
    tone: "text-sky-700 dark:text-sky-300",
    test: (r) => r.confirmation === "Pending" && r.openSteps.length > 0,
  },
  {
    key: "ready",
    label: "Ready to Confirm",
    hint: "Client approved, documents complete, form received, offer signed and onboarding completed — waiting on Confirmation",
    accent: "bg-yellow-400",
    tone: "text-yellow-700 dark:text-yellow-300",
    test: isReady,
  },
  {
    key: "onboarded",
    label: "Onboarded",
    hint: "Confirmed and added to their contract's Active Manpower list",
    accent: "bg-emerald-500",
    tone: "text-emerald-700 dark:text-emerald-300",
    test: (r) => r.onboarded,
  },
  {
    key: "withdrawn",
    label: "Withdrawn",
    hint: "Not going ahead",
    accent: "bg-red-400",
    tone: "text-red-700 dark:text-red-300",
    test: (r) => r.confirmation === "Withdrawn",
  },
];

const LEGEND: RegisterLegend[] = [
  { className: ROW_TINTS.yellow, label: "Ready to confirm" },
  { className: ROW_TINTS.red, label: "Withdrawn" },
];

function rowTint(r: Row): string {
  if (r.confirmation === "Withdrawn") return ROW_TINTS.red;
  if (isReady(r)) return ROW_TINTS.yellow;
  return "";
}

/** Newest first. */
const compare = (a: Row, b: Row) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id;

export default function HrPotentialManpower() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const canWrite = useCanWrite();
  const [addOpen, setAddOpen] = useState(false);
  const [confirming, setConfirming] = useState<Row | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [deleting, setDeleting] = useState<Row | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: listPotentialManpower,
  });
  const { data: contracts = [] } = useQuery({
    queryKey: ["hr-potential-contracts"],
    queryFn: listPotentialContracts,
  });
  const contractById = useMemo(() => new Map(contracts.map((c) => [c.id, c])), [contracts]);
  // Contracts go by their description here, as in the Overall Manpower
  // Database — the same helper, so one contract reads the same in both.
  const contractNames = useMemo(
    () =>
      contractDisplayNames(
        contracts.map((c) => ({ id: c.id, description: c.description, code: potentialContractLabel(c) })),
      ),
    [contracts],
  );

  const rows = useMemo<Row[]>(
    () =>
      (data ?? []).map((r) => {
        const contractCode =
          r.contractId == null
            ? ""
            : potentialContractLabel({
                id: r.contractId,
                ctrNumber: r.contractCtrNumber,
                plant: r.contractPlant,
                subLocation: r.contractSubLocation,
              });
        return {
          ...r,
          contract:
            r.contractId == null
              ? ""
              : contractNames.get(r.contractId) || r.contractDescription?.trim() || contractCode,
          contractCode,
          onboarded: r.confirmation === "Confirmed",
          openSteps: PREREQUISITES.filter((k) => r[k] !== STEP_DONE[k]).map(
            (k) => `${STEP_LABELS[k]} is "${r[k]}"`,
          ),
        };
      }),
    [data, contractNames],
  );

  function putRow(row: PotentialManpower) {
    qc.setQueryData<PotentialManpower[]>(QUERY_KEY, (prev) =>
      prev?.some((r) => r.id === row.id)
        ? prev.map((r) => (r.id === row.id ? row : r))
        : [row, ...(prev ?? [])],
    );
  }

  /** Saves one change. Rejects (after saying why) so an edited cell can put its old value back. */
  async function update(id: number, changes: PotentialChanges) {
    try {
      putRow(await updatePotentialManpower(id, changes));
    } catch (err) {
      toast({
        title: "Not saved",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
      throw err;
    }
  }
  const updateQuietly = (id: number, changes: PotentialChanges) => void update(id, changes).catch(() => {});

  async function confirmOnboarding() {
    if (!confirming) return;
    setConfirmBusy(true);
    try {
      await update(confirming.id, { confirmation: "Confirmed" });
      // The worker now exists on the contract — let those views refetch.
      void qc.invalidateQueries({ queryKey: ["hr-manpower-database"] });
      if (confirming.contractId != null)
        void qc.invalidateQueries({ queryKey: ["manpower", confirming.contractId] });
      toast({
        title: `${confirming.name} onboarded`,
        description: `Added to ${confirming.contract}'s Active Manpower list.`,
      });
      setConfirming(null);
    } catch {
      // update() has already said why; leave the dialog up to read it against.
    } finally {
      setConfirmBusy(false);
    }
  }

  async function removeCandidate() {
    if (!deleting) return;
    try {
      await deletePotentialManpower(deleting.id);
      qc.setQueryData<PotentialManpower[]>(QUERY_KEY, (prev) => prev?.filter((r) => r.id !== deleting.id));
      toast({ title: "Candidate deleted" });
    } catch (err) {
      toast({
        title: "Not deleted",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setDeleting(null);
    }
  }

  const columns = useMemo<RegisterColumn<Row>[]>(() => {
    const dash = <span className="text-muted-foreground">—</span>;
    /** Editable until onboarded; afterwards the worker is edited on the contract. */
    const locked = (r: Row) => !canWrite || r.onboarded;
    const textColumn = (
      key: "name" | "nric" | "phone" | "position",
      label: string,
      width: string,
      extra: Partial<RegisterColumn<Row>> = {},
    ): RegisterColumn<Row> => ({
      key,
      label,
      get: (r) => r[key] ?? "",
      left: true,
      width,
      cell: (r) =>
        locked(r) ? (
          <td className="px-2 py-2 text-left">{r[key] || dash}</td>
        ) : (
          <EditableTextCell
            value={r[key]}
            onCommit={(next) => update(r.id, { [key]: next })}
            minWidth={width}
          />
        ),
      ...extra,
    });
    const stepColumn = (key: Exclude<PotentialStep, "confirmation">): RegisterColumn<Row> => ({
      key,
      label: STEP_LABELS[key],
      get: (r) => r[key],
      width: "min-w-[150px]",
      cell: (r) => (
        <SelectCell
          value={r[key]}
          options={POTENTIAL_STEPS[key].map((v) => ({ value: v, label: v }))}
          onChange={(next) => updateQuietly(r.id, { [key]: next })}
          disabled={locked(r)}
          toneOf={toneOf}
          minWidth="min-w-[150px]"
        />
      ),
    });

    return [
      {
        ...textColumn("name", "Name", "min-w-[180px]"),
        fixed: true,
        // Once onboarded, the name opens the contract they joined.
        cell: (r) =>
          r.onboarded ? (
            <td className="px-2 py-2 font-medium">
              {r.contractId != null ? (
                <Link
                  href={`/contracts/${r.contractId}#manpower`}
                  className="text-primary hover:underline"
                  title="Open the contract they joined"
                >
                  {r.name}
                </Link>
              ) : (
                r.name
              )}
            </td>
          ) : locked(r) ? (
            <td className="px-2 py-2 font-medium">{r.name}</td>
          ) : (
            <EditableTextCell
              value={r.name}
              onCommit={(next) => update(r.id, { name: next })}
              minWidth="min-w-[180px]"
            />
          ),
      },
      textColumn("nric", "NRIC", "min-w-[130px]"),
      textColumn("phone", "Phone", "min-w-[120px]"),
      textColumn("position", "Position", "min-w-[150px]"),
      {
        key: "salary",
        label: "Basic Salary (RM)",
        get: (r) => r.salary ?? "",
        width: "min-w-[120px]",
        // What someone is paid is what they cost Lenog: off screen while
        // presenting, like every other salary and cost column.
        confidential: true,
        excel: "money",
        cell: (r) =>
          locked(r) ? (
            <td className="px-2 py-2 text-center tabular-nums">
              {r.salary ? (
                <>
                  <span className="text-muted-foreground">RM </span>
                  {formatMoney(r.salary)}
                </>
              ) : (
                dash
              )}
            </td>
          ) : (
            // Shown formatted; the server takes "3,500.00" as readily as "3500".
            <EditableTextCell
              value={r.salary == null ? null : formatMoney(r.salary)}
              onCommit={(next) => update(r.id, { salary: next })}
              left={false}
              inputMode="decimal"
              placeholder="RM"
              minWidth="min-w-[120px]"
            />
          ),
      },
      {
        key: "pic",
        label: "PIC",
        get: (r) => r.pic ?? "",
        left: true,
        width: "min-w-[150px]",
        cell: (r) => (
          <EditableTextCell
            value={r.pic}
            onCommit={(next) => update(r.id, { pic: next })}
            disabled={!canWrite}
            placeholder={canWrite ? "Enter PIC…" : ""}
            minWidth="min-w-[150px]"
          />
        ),
      },
      {
        key: "contract",
        label: "Contract",
        // The description, as asked; the code stays on hover and in Contract No.
        get: (r) => r.contract,
        left: true,
        width: "min-w-[220px] max-w-[320px]",
        excelWidth: 40,
        cell: (r) => {
          const title = r.contractId == null ? undefined : `${r.contractCode}\n${r.contract}`;
          if (locked(r))
            return (
              <td className="px-2 py-2 text-left max-w-[320px] truncate" title={title}>
                {r.contract || dash}
              </td>
            );
          // Cancelled contracts aren't offered — unless this row already
          // points at one, which then still has to read correctly.
          const current = r.contractId != null ? contractById.get(r.contractId) : undefined;
          const options = contracts
            .filter((c) => !c.cancelled || c.id === r.contractId)
            .map((c) => ({
              value: String(c.id),
              label: `${contractNames.get(c.id) ?? potentialContractLabel(c)}${c.cancelled ? " (cancelled)" : ""}`,
            }));
          if (r.contractId != null && !current)
            options.unshift({ value: String(r.contractId), label: r.contract || `Contract #${r.contractId}` });
          return (
            <SelectCell
              value={r.contractId == null ? "" : String(r.contractId)}
              options={options}
              blankLabel="— Select contract —"
              onChange={(next) => updateQuietly(r.id, { contractId: next ? Number(next) : null })}
              minWidth="min-w-[220px] max-w-[320px]"
              title={title}
            />
          );
        },
      },
      {
        key: "contractNo",
        label: "Contract No.",
        get: (r) => r.contractCode,
        left: true,
        width: "min-w-[160px]",
      },
      {
        key: "expectedStartDate",
        label: "Expected Start",
        get: (r) => r.expectedStartDate?.slice(0, 10) ?? "",
        date: true,
        width: "min-w-[120px]",
        cell: (r) =>
          locked(r) ? (
            <td className="px-2 py-2 text-center">
              {r.expectedStartDate ? formatDate(r.expectedStartDate.slice(0, 10), "dd/MM/yyyy") : dash}
            </td>
          ) : (
            <DateInputCell
              value={r.expectedStartDate}
              onCommit={(next) => update(r.id, { expectedStartDate: next })}
            />
          ),
      },
      stepColumn("clientConfirmation"),
      stepColumn("documentSubmission"),
      stepColumn("applicationForm"),
      stepColumn("offerLetter"),
      stepColumn("onboardStatus"),
      {
        key: "confirmation",
        label: STEP_LABELS.confirmation,
        get: (r) => r.confirmation,
        width: "min-w-[150px]",
        cell: (r) =>
          r.onboarded ? (
            <td
              className={`px-2 py-2 text-center font-medium ${STATUS_TONES.green}`}
              title={
                r.confirmedAt
                  ? `Confirmed ${format(new Date(r.confirmedAt), "d MMM yyyy")}${r.confirmedByName ? ` by ${r.confirmedByName}` : ""}`
                  : undefined
              }
            >
              Confirmed
            </td>
          ) : (
            <SelectCell
              value={r.confirmation}
              options={POTENTIAL_STEPS.confirmation.map((v) => ({ value: v, label: v }))}
              // "Confirmed" onboards them, so it goes through a confirm step
              // rather than saving on the spot.
              onChange={(next) =>
                next === "Confirmed" ? setConfirming(r) : updateQuietly(r.id, { confirmation: next })
              }
              disabled={!canWrite}
              toneOf={toneOf}
              minWidth="min-w-[150px]"
            />
          ),
      },
      {
        key: "remark",
        label: "Remark",
        get: (r) => r.remark ?? "",
        left: true,
        width: "min-w-[240px]",
        excelWidth: 40,
        cell: (r) => (
          <EditableTextCell
            value={r.remark}
            onCommit={(next) => update(r.id, { remark: next })}
            disabled={!canWrite}
            placeholder={canWrite ? "Add a remark…" : ""}
            multiline
            minWidth="min-w-[240px]"
          />
        ),
      },
    ];
    // update/updateQuietly only reach for qc and toast, which are stable.
  }, [canWrite, contracts, contractById, contractNames]);

  return (
    <div className="container mx-auto p-6 space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <UserPlus className="h-5 w-5" /> Potential Manpower
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          New manpower not yet onboarded, and where each stands. Setting Confirmation to Confirmed adds them to their
          contract's Active Manpower list and the Overall Manpower Database.
        </p>
      </div>

      <div className="bg-card border rounded-lg overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 border-b bg-muted/30">
          <h3 className="text-sm font-semibold">
            Candidates
            {data && <span className="ml-2 text-xs text-muted-foreground font-normal">({rows.length} records)</span>}
          </h3>
          {canWrite && (
            <Button size="sm" className="gap-1.5 h-7 text-xs" onClick={() => setAddOpen(true)}>
              <Plus className="w-3.5 h-3.5" /> Add candidate
            </Button>
          )}
        </div>
        {isLoading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : error ? (
          <div className="m-4 border-destructive/40 bg-destructive/5 flex flex-col items-start gap-2 rounded-lg border p-4 text-sm">
            <div className="flex items-center gap-2 font-medium">
              <TriangleAlert className="h-4 w-4" /> Could not load potential manpower
            </div>
            <p className="text-muted-foreground text-xs">{error instanceof Error ? error.message : "Unknown error"}</p>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <RegisterTable
            rows={rows}
            columns={columns}
            compare={compare}
            sortTitle="Sort by date added"
            storageKey="hr-potential-manpower:column-widths:v1"
            exportTitle="Potential Manpower"
            emptyText={canWrite ? "No candidates yet — add one to start tracking them." : "No candidates yet."}
            cards={CARDS}
            legend={LEGEND}
            // The Contract column names it by description; the code is on
            // hover, searchable, and a click away under Columns.
            defaultHidden={["contractNo"]}
            rowTint={rowTint}
            rowActions={(r) =>
              canWrite && !r.onboarded ? (
                <button
                  type="button"
                  onClick={() => setDeleting(r)}
                  className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                  aria-label={`Delete ${r.name}`}
                  title="Delete — for a candidate added by mistake. Use Withdrawn for one not going ahead."
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              ) : null
            }
          />
        )}
      </div>

      <AddCandidateDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        contracts={contracts}
        contractNames={contractNames}
        onAdded={(row) => {
          putRow(row);
          toast({ title: `${row.name} added` });
        }}
      />

      {/* The onboarding step — says exactly what will happen, and what's still open. */}
      <AlertDialog open={!!confirming} onOpenChange={(open) => !open && !confirmBusy && setConfirming(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm {confirming?.name}?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm">
                {confirming && (!confirming.contractId || !confirming.position) ? (
                  <p className="text-destructive">
                    {!confirming.contractId
                      ? "Pick the contract they're joining first."
                      : "Enter their position first — the contract's manpower list needs one."}
                  </p>
                ) : (
                  confirming && (
                    <p>
                      They will be added to <strong>{confirming.contract}</strong>'s Active Manpower list as Active
                      {confirming.expectedStartDate
                        ? `, starting ${formatDate(confirming.expectedStartDate.slice(0, 10), "d MMM yyyy")}`
                        : ""}
                      {confirming.salary ? `, on a basic salary of RM ${formatMoney(confirming.salary)}` : ""}
                      , and appear in the Overall Manpower Database. This can't be undone here — after this they are
                      edited on the contract.
                    </p>
                  )
                )}
                {confirming && confirming.contractId && confirming.position && !confirming.salary && (
                  <p className="text-xs text-muted-foreground">
                    No basic salary entered — fill it in here first, or set it on the contract afterwards.
                  </p>
                )}
                {confirming && confirming.openSteps.length > 0 && (
                  <div className="rounded-md border border-amber-300 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-400/10 p-3 text-amber-800 dark:text-amber-200">
                    <p className="font-medium">Not every step is done:</p>
                    <ul className="mt-1 list-disc pl-5 text-xs">
                      {confirming.openSteps.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={confirmBusy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={confirmBusy || !confirming?.contractId || !confirming?.position}
              onClick={(e) => {
                // Stays up until the server answers, so an error is read here.
                e.preventDefault();
                void confirmOnboarding();
              }}
            >
              {confirmBusy && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />}
              Confirm &amp; onboard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the candidate and their step history for good. For someone who isn't going ahead, set
              Confirmation to Withdrawn instead — that keeps the record.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => void removeCandidate()}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

const EMPTY_FORM = { name: "", nric: "", phone: "", position: "", salary: "", pic: "", contractId: "", expectedStartDate: "" };

function AddCandidateDialog({
  open,
  onOpenChange,
  contracts,
  contractNames,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contracts: PotentialContract[];
  contractNames: Map<number, string>;
  onAdded: (row: PotentialManpower) => void;
}) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const set = (k: keyof typeof EMPTY_FORM) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      setFormError("Name is required.");
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const row = await createPotentialManpower({
        name: form.name,
        nric: form.nric,
        phone: form.phone,
        position: form.position,
        salary: form.salary,
        pic: form.pic,
        contractId: form.contractId ? Number(form.contractId) : null,
        expectedStartDate: form.expectedStartDate || null,
      });
      onAdded(row);
      setForm(EMPTY_FORM);
      onOpenChange(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setFormError(null);
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Add candidate</DialogTitle>
            <DialogDescription>
              Everything but the name can be filled in later, in the table. Contract and position are needed before
              they can be confirmed; the basic salary becomes theirs on the contract when they are.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-4">
            <div className="space-y-1">
              <Label htmlFor="pm-name">Name *</Label>
              <Input id="pm-name" value={form.name} onChange={set("name")} autoFocus />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="pm-nric">NRIC</Label>
                <Input id="pm-nric" value={form.nric} onChange={set("nric")} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="pm-phone">Phone</Label>
                <Input id="pm-phone" value={form.phone} onChange={set("phone")} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="pm-position">Position</Label>
                <Input id="pm-position" value={form.position} onChange={set("position")} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="pm-salary">Basic Salary (RM)</Label>
                <Input
                  id="pm-salary"
                  inputMode="decimal"
                  placeholder="e.g. 3,500.00"
                  value={form.salary}
                  onChange={set("salary")}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="pm-pic">PIC</Label>
              <Input id="pm-pic" value={form.pic} onChange={set("pic")} maxLength={200} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pm-contract">Contract</Label>
              <select
                id="pm-contract"
                value={form.contractId}
                onChange={set("contractId")}
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="">— Select later —</option>
                {contracts
                  .filter((c) => !c.cancelled)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {contractNames.get(c.id) ?? potentialContractLabel(c)}
                    </option>
                  ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="pm-start">Expected start date</Label>
              <Input id="pm-start" type="date" value={form.expectedStartDate} onChange={set("expectedStartDate")} />
            </div>
            {formError && <p className="text-sm text-destructive">{formError}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />}
              Add candidate
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
