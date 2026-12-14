import { useMemo, useState } from "react";
import { Link } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { CalendarClock, Database, Pencil, TriangleAlert, UserX, Users } from "lucide-react";
import { hasAdminAccess } from "@workspace/db/permissions";
import { lastWorkingDayOf } from "@workspace/db/manpower-activity";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth-context";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { useCanWrite } from "@/components/module-scope";
import {
  EditableTextCell,
  ROW_TINTS,
  RegisterTable,
  STATUS_TONES,
  type RegisterCard,
  type RegisterColumn,
  type RegisterLegend,
} from "@/components/register-table";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/hr-payroll-api";
import {
  EXPIRING_WITHIN_MONTHS,
  contractHref,
  contractDisplayNames,
  contractLabel,
  daysLeft,
  expiryState,
  expiryWindow,
  listHrmsUnplaced,
  listManpowerDatabase,
  sameIc,
  saveLastWorkingDay,
  saveManpowerRemark,
  type HrmsPerson,
  type ManpowerDatabaseRow,
} from "@/lib/hr-manpower-database-api";

/**
 * Overall Manpower Database — every worker on every contract's Active
 * Manpower list, in the SRF List's table style (components/register-table).
 *
 * Two tabs over the same rows. All Manpower is read-only — workers are edited
 * on their contract. Expiring Soon narrows to Active workers whose contract
 * ends within EXPIRING_WITHIN_MONTHS (or already has, while they are still
 * Active), and carries the one thing HR writes here: a free-text remark.
 *
 * Workers linked to HRMS's External Manpower Database (HRMS badge) take their
 * position, attached to, contract owner, dates, phone and remark from HRMS.
 * Their name, IC and salary stay the contract's, with HRMS's shown underneath
 * wherever the two differ. A third tab lists the people HRMS has who are on
 * no contract here.
 */

type Mode = "all" | "expiring";

type Row = ManpowerDatabaseRow & {
  /** The contract's description (its code if it has none), unique across the list. */
  contract: string;
  /** CTR number · plant · sub location — the Contract No. column and the tooltip. */
  contractCode: string;
  href: string | null;
  days: number | null;
  expiry: "ended" | "expiring" | "ok";
  /** Ends within a month — the Expiring Soon tab's most urgent band. */
  withinMonth: boolean;
};

const STATUS_COLORS: Record<string, string> = {
  Active: STATUS_TONES.green,
  Inactive: STATUS_TONES.red,
};

/**
 * Each tab's columns, in order. All Manpower leads with the contract, since it
 * is ordered by contract — each contract's namelist reads as one block.
 * Remark is last on Expiring Soon by request.
 */
const MODE_COLUMNS: Record<Mode, string[]> = {
  all: [
    "contract",
    "name",
    "nric",
    "age",
    "position",
    "reportingDepartment",
    "salary",
    "contractNo",
    "attachedTo",
    "contractStartDate",
    "contractEndDate",
    "status",
    "lastWorkingDay",
    "hrms",
    "contractTerm",
    "level",
    "hrmsEpf",
    "hrmsSocso",
    "hrmsEis",
    "hrmsAllowances",
  ],
  expiring: [
    "name",
    "nric",
    "position",
    "reportingDepartment",
    "salary",
    "contract",
    "contractNo",
    "attachedTo",
    "contractStartDate",
    "contractEndDate",
    "daysLeft",
    "remark",
  ],
};

// The Contract column already names the contract by its description; the
// code is on hover there, searchable, and a click away under Columns.
const DEFAULT_HIDDEN: Record<Mode, string[]> = {
  all: ["contractNo", "hrmsEpf", "hrmsSocso", "hrmsEis", "hrmsAllowances"],
  expiring: ["contractNo"],
};

/** HRMS's value under the contract's own, where the two disagree. */
function hrmsDiffers(r: Row, field: "name" | "nric" | "salary"): string | null {
  const h = r.hrms;
  if (!h || h.status === "removed") return null;
  if (field === "name") return (h.name ?? "").trim() !== (r.name ?? "").trim() ? h.name || "(blank)" : null;
  if (field === "nric") return sameIc(h.icNumber, r.nric) ? null : h.icNumber || "(blank)";
  const a = h.basicSalary == null ? null : Number(h.basicSalary);
  const b = r.salary == null || r.salary === "" ? null : Number(r.salary);
  return a === b ? null : a == null ? "(blank)" : `RM ${formatMoney(h.basicSalary!)}`;
}

const hrmsNote = (value: string | null) =>
  value == null ? null : (
    <div
      className="text-[10px] font-normal text-amber-700 dark:text-amber-300"
      title="HRMS has a different value. The contract keeps its own, because claims and payroll match on it."
    >
      HRMS: {value}
    </div>
  );

const moneyCell = (dash: React.ReactNode, v: string | null | undefined) => (
  <td className="px-2 py-2 text-center tabular-nums">
    {v == null || v === "" ? (
      dash
    ) : (
      <>
        <span className="text-muted-foreground">RM </span>
        {formatMoney(v)}
      </>
    )}
  </td>
);

/** The last working day a row shows, YYYY-MM-DD, or "". */
const lastDayOf = (r: Row) => (r.inactiveFrom ? lastWorkingDayOf(r.inactiveFrom) : "");

/** HRMS link state as words, for the column and the export. */
const hrmsWord = (r: Row) =>
  !r.hrms
    ? "Not linked"
    : r.hrms.status === "linked"
      ? "Linked"
      : r.hrms.status === "terminated"
        ? "Terminated in HRMS"
        : "Removed in HRMS";

function buildColumns(
  canWrite: boolean,
  saveRemark: (id: number, remark: string) => Promise<void>,
  editLastDay: ((r: Row) => void) | null,
): Record<string, RegisterColumn<Row>> {
  const dash = <span className="text-muted-foreground">—</span>;
  const dateCell = (v: string) => (
    <td className="px-2 py-2 text-center">{v ? formatDate(v, "dd/MM/yyyy") : dash}</td>
  );
  return {
    name: {
      key: "name",
      label: "Name",
      get: (r) => r.name ?? "",
      fixed: true,
      left: true,
      width: "min-w-[180px]",
      // The SRF Reference of this table: the one cell that opens the record.
      cell: (r) => (
        <td className="px-2 py-2 font-medium">
          {r.href ? (
            <Link href={r.href} className="text-primary hover:underline" title="Open this worker's contract">
              {r.name || "Unnamed"}
            </Link>
          ) : (
            <span className="text-muted-foreground" title="This worker's contract no longer exists">
              {r.name || "Unnamed"}
            </span>
          )}
          {hrmsNote(hrmsDiffers(r, "name"))}
        </td>
      ),
    },
    nric: {
      key: "nric",
      label: "NRIC",
      get: (r) => r.nric ?? "",
      width: "min-w-[120px]",
      cell: (r) => (
        <td className="px-2 py-2 text-center">
          {r.nric || dash}
          {hrmsNote(hrmsDiffers(r, "nric"))}
        </td>
      ),
    },
    age: {
      key: "age",
      label: "Age",
      get: (r) => (r.age == null ? "" : String(r.age)),
      width: "min-w-[60px]",
      excel: "number",
    },
    position: { key: "position", label: "Position", get: (r) => r.position ?? "", left: true, width: "min-w-[150px]" },
    reportingDepartment: {
      key: "reportingDepartment",
      label: "Department",
      get: (r) => r.reportingDepartment ?? "",
      width: "min-w-[110px]",
    },
    salary: {
      key: "salary",
      label: "Basic Salary (RM)",
      get: (r) => r.salary ?? "",
      width: "min-w-[110px]",
      // What a worker is paid is what they cost Lenog, so it leaves the
      // screen while presenting, as the SRF List's cost columns do.
      confidential: true,
      excel: "money",
      cell: (r) => (
        <td className="px-2 py-2 text-center tabular-nums">
          {r.salary == null || r.salary === "" ? (
            dash
          ) : (
            <>
              <span className="text-muted-foreground">RM </span>
              {formatMoney(r.salary)}
            </>
          )}
          {hrmsNote(hrmsDiffers(r, "salary"))}
        </td>
      ),
    },
    contract: {
      key: "contract",
      label: "Contract",
      // The description, as asked — what people know a job by. The code
      // stays on hover and in the Contract No. column.
      get: (r) => r.contract,
      left: true,
      width: "min-w-[220px] max-w-[320px]",
      excelWidth: 40,
      cell: (r) => (
        <td
          className={`px-2 py-2 text-left max-w-[320px] truncate ${r.contractFound ? "" : "italic text-muted-foreground"}`}
          title={r.contractFound ? `${r.contractCode}${r.contractDescription ? `\n${r.contractDescription}` : ""}` : undefined}
        >
          {r.contract}
        </td>
      ),
    },
    contractNo: {
      key: "contractNo",
      label: "Contract No.",
      get: (r) => (r.contractFound ? r.contractCode : ""),
      left: true,
      width: "min-w-[160px]",
    },
    attachedTo: { key: "attachedTo", label: "Attached To", get: (r) => r.attachedTo ?? "", width: "min-w-[120px]" },
    contractStartDate: {
      key: "contractStartDate",
      label: "Contract Start",
      get: (r) => r.contractStartDate?.slice(0, 10) ?? "",
      date: true,
      width: "min-w-[110px]",
      cell: (r) => dateCell(r.contractStartDate?.slice(0, 10) ?? ""),
    },
    contractEndDate: {
      key: "contractEndDate",
      label: "Contract End",
      get: (r) => r.contractEndDate?.slice(0, 10) ?? "",
      date: true,
      width: "min-w-[110px]",
      cell: (r) => dateCell(r.contractEndDate?.slice(0, 10) ?? ""),
    },
    daysLeft: {
      key: "daysLeft",
      label: "Days Left",
      get: (r) => (r.days == null ? "" : String(r.days)),
      width: "min-w-[90px]",
      excel: "number",
      cell: (r) => (
        <td
          className={`px-2 py-2 text-center tabular-nums ${r.days != null && r.days < 0 ? "font-medium text-orange-700 dark:text-orange-300" : ""}`}
        >
          {r.days == null ? dash : r.days < 0 ? `Ended ${-r.days}d ago` : r.days === 0 ? "Ends today" : `${r.days}d`}
        </td>
      ),
    },
    status: {
      key: "status",
      label: "Status",
      get: (r) => r.status,
      width: "min-w-[90px]",
      cell: (r) => <td className={`px-2 py-2 text-center font-medium ${STATUS_COLORS[r.status] ?? ""}`}>{r.status}</td>,
    },
    lastWorkingDay: {
      key: "lastWorkingDay",
      label: "Last Working Day",
      get: lastDayOf,
      date: true,
      width: "min-w-[130px]",
      // The date that keeps a leaver in the months they worked. HRMS's
      // comes from a termination there; any other a super admin sets here.
      cell: (r) => {
        const day = lastDayOf(r);
        const fromHrms = r.inactiveSource === "hrms_termination";
        const needsDate = r.status === "Inactive" && !r.inactiveFrom;
        return (
          <td className="px-2 py-2 text-center">
            <div className="flex items-center justify-center gap-1">
              {day ? (
                <span title={fromHrms ? "Set by a termination in HRMS" : "Set in ODOS"}>
                  {formatDate(day, "dd/MM/yyyy")}
                  {fromHrms && <span className="ml-1 text-[10px] text-sky-700 dark:text-sky-300">HRMS</span>}
                </span>
              ) : needsDate ? (
                <span
                  className="text-[11px] font-medium text-red-700 dark:text-red-300"
                  title="Inactive with no date, so hidden from every month, including the ones worked"
                >
                  No date
                </span>
              ) : (
                dash
              )}
              {editLastDay && !fromHrms && (needsDate || r.inactiveSource === "manual" || r.status === "Active") && (
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground"
                  aria-label={`Set ${r.name ?? "worker"}'s last working day`}
                  title="Set the last working day"
                  onClick={() => editLastDay(r)}
                >
                  <Pencil className="h-3 w-3" />
                </button>
              )}
            </div>
          </td>
        );
      },
    },
    hrms: {
      key: "hrms",
      label: "HRMS",
      get: hrmsWord,
      width: "min-w-[100px]",
      cell: (r) => (
        <td
          className={`px-2 py-2 text-center text-[11px] font-medium ${r.hrms?.status === "linked" ? "text-sky-700 dark:text-sky-300" : r.hrms?.status === "terminated" ? "text-amber-700 dark:text-amber-300" : r.hrms ? "text-red-700 dark:text-red-300" : "text-muted-foreground"}`}
          title={
            r.hrms?.status === "linked"
              ? "In HRMS's External Manpower Database. Position, attached to, contract owner, dates, phone and remark come from HRMS."
              : r.hrms?.status === "terminated"
                ? "Terminated in HRMS. Shown in every month up to the last working day, then Inactive."
                : r.hrms
                  ? "Deleted in HRMS, so this worker was set to Inactive."
                  : "No person in HRMS matches this worker's IC yet."
          }
        >
          {hrmsWord(r)}
        </td>
      ),
    },
    contractTerm: {
      key: "contractTerm",
      label: "Contract Term",
      get: (r) => r.hrms?.contractTerm ?? "",
      width: "min-w-[100px]",
    },
    level: { key: "level", label: "Level", get: (r) => r.hrms?.level ?? "", width: "min-w-[110px]" },
    hrmsEpf: {
      key: "hrmsEpf",
      label: "EPF (Employer, HRMS)",
      get: (r) => r.hrms?.basicEpf ?? "",
      width: "min-w-[110px]",
      confidential: true,
      excel: "money",
      cell: (r) => moneyCell(dash, r.hrms?.basicEpf),
    },
    hrmsSocso: {
      key: "hrmsSocso",
      label: "SOCSO (Employer, HRMS)",
      get: (r) => r.hrms?.basicSocso ?? "",
      width: "min-w-[110px]",
      confidential: true,
      excel: "money",
      cell: (r) => moneyCell(dash, r.hrms?.basicSocso),
    },
    hrmsEis: {
      key: "hrmsEis",
      label: "EIS (Employer, HRMS)",
      get: (r) => r.hrms?.basicEis ?? "",
      width: "min-w-[110px]",
      confidential: true,
      excel: "money",
      cell: (r) => moneyCell(dash, r.hrms?.basicEis),
    },
    hrmsAllowances: {
      key: "hrmsAllowances",
      label: "Other Allowances (HRMS)",
      get: (r) => r.hrms?.otherAllowances ?? "",
      width: "min-w-[110px]",
      confidential: true,
      excel: "money",
      cell: (r) => moneyCell(dash, r.hrms?.otherAllowances),
    },
    remark: {
      key: "remark",
      label: "Remark",
      get: (r) => r.remark ?? "",
      left: true,
      width: "min-w-[240px]",
      excelWidth: 40,
      // Who wrote it and when sits underneath, so a remark left over from an
      // earlier contract period reads as old.
      // A linked worker's remark is HRMS's, and arrives with every sync.
      cell: (r) => (
        <EditableTextCell
          value={r.remark}
          onCommit={(next) => saveRemark(r.id, next)}
          disabled={!canWrite || (!!r.hrms && r.hrms.status !== "removed")}
          placeholder={r.hrms && r.hrms.status !== "removed" ? "Remarks come from HRMS" : canWrite ? "Add a remark…" : ""}
          multiline
          minWidth="min-w-[240px]"
          footer={
            r.remark && r.remarkUpdatedAt
              ? `${r.remarkUpdatedBy ?? "Unknown"} · ${format(new Date(r.remarkUpdatedAt), "d MMM yyyy")}`
              : null
          }
        />
      ),
    },
  };
}

/* ── Not on a Contract ───────────────────────────────────────────────────
   People in HRMS's External Manpower Database who are on no contract here.
   Read-only: they are edited in HRMS, and adding one to a contract's Active
   Manpower list with the same IC links them on the next sync. */

type UnplacedRow = HrmsPerson & { id: number };

function unplacedColumns(): RegisterColumn<UnplacedRow>[] {
  const dash = <span className="text-muted-foreground">—</span>;
  const text = (key: keyof HrmsPerson, label: string, width = "min-w-[120px]", left = false): RegisterColumn<UnplacedRow> => ({
    key,
    label,
    get: (r) => (r[key] == null ? "" : String(r[key])),
    width,
    left,
  });
  const date = (key: "contractStartDate" | "contractEndDate", label: string): RegisterColumn<UnplacedRow> => ({
    key,
    label,
    get: (r) => r[key] ?? "",
    date: true,
    width: "min-w-[110px]",
    cell: (r) => <td className="px-2 py-2 text-center">{r[key] ? formatDate(r[key]!, "dd/MM/yyyy") : dash}</td>,
  });
  return [
    { ...text("name", "Name", "min-w-[180px]", true), fixed: true },
    text("icNumber", "NRIC"),
    { ...text("age", "Age", "min-w-[60px]"), excel: "number" },
    text("position", "Position", "min-w-[150px]", true),
    text("contractTerm", "Contract Term", "min-w-[100px]"),
    text("level", "Level", "min-w-[110px]"),
    text("attachedTo", "Attached To"),
    text("contractPic", "Contract PIC"),
    {
      key: "basicSalary",
      label: "Basic Salary (RM)",
      get: (r) => r.basicSalary ?? "",
      width: "min-w-[110px]",
      confidential: true,
      excel: "money",
      cell: (r) => moneyCell(dash, r.basicSalary),
    },
    date("contractStartDate", "Contract Start"),
    date("contractEndDate", "Contract End"),
    text("phone", "Phone"),
    text("remark", "Remark", "min-w-[240px]", true),
  ];
}

/* Row tints and cards — the SRF List's colours, so a colour means the same
   kind of thing in both: red is finished with, orange is past its end date
   with nothing done, yellow is live and worth watching. */
function rowTintFor(mode: Mode) {
  return (r: Row): string => {
    if (r.status === "Inactive") return ROW_TINTS.red;
    if (r.expiry === "ended") return ROW_TINTS.orange;
    // On All Manpower every expiring worker is flagged; on Expiring Soon,
    // where every row is expiring, only the nearest band is.
    if (mode === "all" ? r.expiry === "expiring" : r.withinMonth) return ROW_TINTS.yellow;
    return "";
  };
}

const LEGEND: Record<Mode, RegisterLegend[]> = {
  all: [
    { className: ROW_TINTS.yellow, label: `Ends within ${EXPIRING_WITHIN_MONTHS} months` },
    { className: ROW_TINTS.orange, label: "Past end date" },
    { className: ROW_TINTS.red, label: "Inactive" },
  ],
  expiring: [
    { className: ROW_TINTS.yellow, label: "Ends within 1 month" },
    { className: ROW_TINTS.orange, label: "Past end date" },
  ],
};

const PAST_END: RegisterCard<Row> = {
  key: "ended",
  label: "Past End Date",
  hint: "Still Active, but the contract end date has passed",
  accent: "bg-orange-400",
  tone: "text-orange-700 dark:text-orange-300",
  test: (r) => r.expiry === "ended",
};

const CARDS: Record<Mode, RegisterCard<Row>[]> = {
  all: [
    {
      key: "active",
      label: "Active",
      hint: "Workers marked Active on their contract",
      accent: "bg-emerald-500",
      tone: "text-emerald-700 dark:text-emerald-300",
      test: (r) => r.status === "Active",
    },
    {
      key: "expiring",
      label: "Expiring Soon",
      hint: `Active, contract ends within ${EXPIRING_WITHIN_MONTHS} months`,
      accent: "bg-yellow-400",
      tone: "text-yellow-700 dark:text-yellow-300",
      test: (r) => r.expiry === "expiring",
    },
    PAST_END,
    {
      key: "inactive",
      label: "Inactive",
      hint: "Workers marked Inactive on their contract",
      accent: "bg-red-400",
      tone: "text-red-700 dark:text-red-300",
      test: (r) => r.status === "Inactive",
    },
    {
      key: "no-date",
      label: "Inactive, No Date",
      hint: "Inactive with no last working day, so missing from the months they worked. A super admin can set the date.",
      accent: "bg-slate-400",
      tone: "text-foreground",
      test: (r) => r.status === "Inactive" && !r.inactiveFrom,
    },
  ],
  expiring: [
    PAST_END,
    {
      key: "month",
      label: "Within 1 Month",
      hint: "Contract ends within the next month",
      accent: "bg-yellow-400",
      tone: "text-yellow-700 dark:text-yellow-300",
      test: (r) => r.expiry === "expiring" && r.withinMonth,
    },
    {
      key: "two-months",
      label: "1 – 2 Months",
      hint: "Contract ends between one and two months from now",
      accent: "bg-sky-400",
      tone: "text-sky-700 dark:text-sky-300",
      test: (r) => r.expiry === "expiring" && !r.withinMonth,
    },
    {
      key: "no-remark",
      label: "No Remark Yet",
      hint: "Nobody has written a remark for this worker",
      accent: "bg-slate-400",
      tone: "text-foreground",
      test: (r) => !r.remark,
    },
  ],
};

/**
 * All Manpower by contract, earliest contract first (asked for 2026-10-06):
 * the master contract's start date, then the contract, then the worker's name.
 * Expiring Soon stays soonest end date first — the most overdue at the top —
 * because that tab is for acting on, not reading by contract.
 */
const COMPARE: Record<Mode, (a: Row, b: Row) => number> = {
  all: (a, b) =>
    blanksLast(a.masterContractStartDate, b.masterContractStartDate) ||
    blanksLast(a.contract, b.contract) ||
    blanksLast(a.name, b.name) ||
    a.id - b.id,
  expiring: (a, b) => blanksLast(a.contractEndDate, b.contractEndDate) || blanksLast(a.name, b.name) || a.id - b.id,
};
function blanksLast(a: string | null, b: string | null): number {
  if (!a !== !b) return a ? -1 : 1;
  return (a ?? "").localeCompare(b ?? "");
}

export default function HrManpowerDatabase() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const canWrite = useCanWrite();
  // The open tab lives in the hash, as on the contract workspace, so
  // #expiring can be linked to and survives a refresh.
  const [tab, setTab] = useState<Mode | "unplaced">(() => {
    const hash = typeof window !== "undefined" ? window.location.hash : "";
    return hash === "#expiring" ? "expiring" : hash === "#unplaced" ? "unplaced" : "all";
  });
  const changeTab = (v: string) => {
    setTab(v as Mode | "unplaced");
    if (typeof window !== "undefined") window.location.hash = v;
  };

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["hr-manpower-database"],
    queryFn: listManpowerDatabase,
  });

  // Once per page load: "today" for the expiry bands.
  const windows = useMemo(() => ({ soon: expiryWindow(), month: expiryWindow(new Date(), 1) }), []);

  const rows = useMemo<Row[]>(() => {
    const list = data ?? [];
    const names = contractDisplayNames(
      list
        .filter((r) => r.contractFound)
        .map((r) => ({ id: r.contractId, description: r.contractDescription, code: contractLabel(r) })),
    );

    return list.map((r) => {
      const expiry = expiryState(r, windows.soon);
      const end = r.contractEndDate?.slice(0, 10) ?? "";
      return {
        ...r,
        contract: (r.contractFound && names.get(r.contractId)) || contractLabel(r),
        contractCode: contractLabel(r),
        href: contractHref(r),
        days: daysLeft(r.contractEndDate, windows.soon.today),
        expiry,
        withinMonth: expiry !== "ok" && end !== "" && end <= windows.month.until,
      };
    });
  }, [data, windows]);

  const expiringRows = useMemo(() => rows.filter((r) => r.expiry !== "ok"), [rows]);

  const unplaced = useQuery({
    queryKey: ["hr-manpower-database", "hrms-unplaced"],
    queryFn: listHrmsUnplaced,
  });
  const unplacedRows = useMemo<UnplacedRow[]>(
    () => (unplaced.data ?? []).map((p) => ({ ...p, id: p.hrmsId })),
    [unplaced.data],
  );

  async function saveRemark(id: number, remark: string) {
    try {
      const state = await saveManpowerRemark(id, remark);
      qc.setQueryData<ManpowerDatabaseRow[]>(["hr-manpower-database"], (prev) =>
        prev?.map((r) => (r.id === id ? { ...r, ...state } : r)),
      );
    } catch (err) {
      toast({
        title: "Remark not saved",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
      throw err;
    }
  }

  const { user } = useAuth();
  const superAdmin = !!user && hasAdminAccess(user);
  const [editing, setEditing] = useState<Row | null>(null);
  const [lastDay, setLastDay] = useState("");
  const [savingDay, setSavingDay] = useState(false);
  const openLastDay = (r: Row) => {
    setEditing(r);
    setLastDay(lastDayOf(r));
  };
  async function saveLastDay(value: string | null) {
    if (!editing) return;
    setSavingDay(true);
    try {
      const state = await saveLastWorkingDay(editing.id, value);
      qc.setQueryData<ManpowerDatabaseRow[]>(["hr-manpower-database"], (prev) =>
        prev?.map((r) => (r.id === editing.id ? { ...r, ...state } : r)),
      );
      toast({ title: value ? "Last working day saved" : "Last working day cleared" });
      setEditing(null);
    } catch (err) {
      toast({
        title: "Not saved",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setSavingDay(false);
    }
  }

  const allColumns = buildColumns(canWrite, saveRemark, superAdmin && canWrite ? openLastDay : null);
  const columnsFor = (mode: Mode) => MODE_COLUMNS[mode].map((k) => allColumns[k]);

  const body = (mode: Mode, list: Row[], title: string) => (
    <div className="bg-card border rounded-lg overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b bg-muted/30">
        <h3 className="text-sm font-semibold">
          {title}
          {data && <span className="ml-2 text-xs text-muted-foreground font-normal">({list.length} records)</span>}
        </h3>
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
            <TriangleAlert className="h-4 w-4" /> Could not load the manpower database
          </div>
          <p className="text-muted-foreground text-xs">{error instanceof Error ? error.message : "Unknown error"}</p>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <RegisterTable
          rows={list}
          columns={columnsFor(mode)}
          compare={COMPARE[mode]}
          sortTitle={mode === "expiring" ? "Sort by contract end date" : "Sort by contract start date (earliest first)"}
          storageKey={`hr-manpower-database:${mode}:column-widths:v1`}
          exportTitle={mode === "expiring" ? "Manpower Expiring Soon" : "Overall Manpower Database"}
          emptyText={
            mode === "expiring"
              ? `No Active worker's contract ends within the next ${EXPIRING_WITHIN_MONTHS} months.`
              : "No manpower has been registered on any contract yet."
          }
          defaultHidden={DEFAULT_HIDDEN[mode]}
          cards={CARDS[mode]}
          legend={LEGEND[mode]}
          rowTint={rowTintFor(mode)}
        />
      )}
    </div>
  );

  return (
    <div className="container mx-auto p-6 space-y-4">
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Last working day</DialogTitle>
            <DialogDescription>
              {editing?.name ?? "This worker"} on {editing?.contract}. They stay on this contract's Active Manpower,
              PO/SRF Tracker and Payroll Summary for every month up to this day, and drop off from the month after.
              Other contracts they are on are not changed.
            </DialogDescription>
          </DialogHeader>
          <Input
            type="date"
            value={lastDay}
            onChange={(e) => setLastDay(e.target.value)}
            aria-label="Last working day"
          />
          <DialogFooter className="gap-2 sm:justify-between">
            <Button
              variant="ghost"
              disabled={savingDay || !editing?.inactiveFrom}
              onClick={() => void saveLastDay(null)}
            >
              Clear date
            </Button>
            <Button disabled={savingDay || !lastDay} onClick={() => void saveLastDay(lastDay)}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <Database className="h-5 w-5" /> Overall Manpower Database
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Every worker on every live contract's Active Manpower list, earliest contract first. Closed contracts'
          namelists aren't shown. Workers are added and edited on their contract — or confirmed from Potential
          Manpower — click a name to open their contract.
        </p>
      </div>

      <Tabs value={tab} onValueChange={changeTab}>
        <TabsList className="h-8">
          <TabsTrigger value="all" className="text-[11px] gap-1.5 px-2.5">
            <Users className="w-3 h-3" /> All Manpower
          </TabsTrigger>
          <TabsTrigger value="expiring" className="text-[11px] gap-1.5 px-2.5">
            <CalendarClock className="w-3 h-3" /> Expiring Soon
            {data && (
              <span className="ml-0.5 rounded-full bg-yellow-400/25 text-yellow-800 dark:text-yellow-200 px-1.5 text-[10px] font-semibold tabular-nums">
                {expiringRows.length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="unplaced" className="text-[11px] gap-1.5 px-2.5">
            <UserX className="w-3 h-3" /> In HRMS, Not on a Contract
            {unplaced.data && (
              <span className="ml-0.5 rounded-full bg-sky-400/20 text-sky-800 dark:text-sky-200 px-1.5 text-[10px] font-semibold tabular-nums">
                {unplacedRows.length}
              </span>
            )}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="all" className="mt-3">
          {body("all", rows, "All Manpower")}
        </TabsContent>
        <TabsContent value="expiring" className="mt-3">
          {body("expiring", expiringRows, `Expiring Soon — contract ends within ${EXPIRING_WITHIN_MONTHS} months`)}
        </TabsContent>
        <TabsContent value="unplaced" className="mt-3">
          <div className="bg-card border rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b bg-muted/30">
              <h3 className="text-sm font-semibold">
                In HRMS, Not on a Contract
                {unplaced.data && (
                  <span className="ml-2 text-xs text-muted-foreground font-normal">({unplacedRows.length} records)</span>
                )}
              </h3>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                People in HRMS's External Manpower Database who aren't on any contract's Active Manpower list. Edit them in
                HRMS. Adding one to a contract with the same IC links them within 15 minutes.
              </p>
            </div>
            {unplaced.isLoading ? (
              <div className="p-6 space-y-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            ) : unplaced.error ? (
              <div className="m-4 text-sm text-destructive">
                {unplaced.error instanceof Error ? unplaced.error.message : "Could not load HRMS's list"}
              </div>
            ) : (
              <RegisterTable
                rows={unplacedRows}
                columns={unplacedColumns()}
                compare={(a, b) => blanksLast(a.name, b.name) || a.id - b.id}
                sortTitle="Sort by name"
                storageKey="hr-manpower-database:hrms-unplaced:column-widths:v1"
                exportTitle="HRMS Manpower Not on a Contract"
                emptyText="Everyone in HRMS's External Manpower Database is on a contract here."
              />
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
