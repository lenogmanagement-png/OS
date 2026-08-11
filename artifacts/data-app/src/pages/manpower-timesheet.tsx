import { useState, useMemo, useRef } from "react";
import { Link } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  ArrowLeft,
  Loader2,
  FileText,
  Printer,
  Trash2,
  Upload,
} from "lucide-react";
import { printArea } from "@/lib/print-utils";
import { ManpowerTimesheetDocument } from "@/components/manpower-timesheet-document";
import {
  knownHolidayName,
  isSunday,
  isSaturday,
  toLocalDateString,
} from "@/lib/malaysia-holidays";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useManpowerAuth } from "@/components/manpower-auth-provider";
import {
  listTimesheetPeriods,
  createTimesheetPeriod,
  getTimesheetPeriod,
  updateTimesheetPeriod,
  deleteTimesheetPeriod,
  upsertTimesheetEntry,
  getMyContract,
  listTimesheetAttachments,
  uploadTimesheetAttachments,
  deleteTimesheetAttachment,
  timesheetAttachmentFileUrl,
  type TimesheetEntry,
} from "@/lib/manpower-timesheet-api";

function firstAndLastOfCurrentMonth(): { start: string; end: string } {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return { start: toLocalDateString(start), end: toLocalDateString(end) };
}

function datesBetween(start: string, end: string): string[] {
  const dates: string[] = [];
  let cur = new Date(start + "T00:00:00");
  const last = new Date(end + "T00:00:00");
  while (cur <= last) {
    dates.push(toLocalDateString(cur));
    cur = new Date(cur.getTime() + 24 * 60 * 60 * 1000);
  }
  return dates;
}

// Malaysia / Federal Territory of Labuan public holidays — see
// lib/malaysia-holidays.ts for the actual list and important caveats
// about moving Islamic/lunar dates.
function dayLabel(dateStr: string): string {
  const d = new Date(dateStr + "T00:00:00");
  const weekday = d.toLocaleDateString("en-US", { weekday: "short" });
  return `${d.getDate()}-${d.toLocaleDateString("en-US", { month: "short" })} (${weekday})`;
}

// Malaysia / Federal Territory of Labuan public holidays — see
// lib/malaysia-holidays.ts for the actual list and important caveats
// about moving Islamic/lunar dates.

function periodRangeLabel(dateStart: string, dateEnd: string): string {
  const fmt = (s: string) => {
    const d = new Date(s + "T00:00:00");
    return d.toLocaleDateString("en-MY", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };
  return `${fmt(dateStart)} – ${fmt(dateEnd)}`;
}

/* ── Period list — the starting screen ──────────────────────────────── */
function PeriodList({ onOpen }: { onOpen: (id: number) => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const defaults = firstAndLastOfCurrentMonth();
  const [dateStart, setDateStart] = useState(defaults.start);
  const [dateEnd, setDateEnd] = useState(defaults.end);
  const [srfRef, setSrfRef] = useState("");
  const [location, setLocation] = useState("");
  const [client, setClient] = useState("");

  const { data: periods, isLoading } = useQuery({
    queryKey: ["timesheet-periods"],
    queryFn: listTimesheetPeriods,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createTimesheetPeriod({
        dateStart,
        dateEnd,
        srfRef: srfRef || null,
        location: location || null,
        client: client || null,
      }),
    onSuccess: (period) => {
      queryClient.invalidateQueries({ queryKey: ["timesheet-periods"] });
      setDialogOpen(false);
      onOpen(period.id);
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to create timesheet",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteTimesheetPeriod,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["timesheet-periods"] });
      toast({ title: "Timesheet deleted" });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to delete",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  return (
    <div className="p-6 max-w-2xl mx-auto space-y-6">
      <Link
        href="/manpower"
        className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Back
      </Link>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold flex items-center gap-2">
            <FileText className="w-5 h-5 text-primary" />
            My Timesheets
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Pick a date range to see or start a timesheet for that period.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button className="gap-1.5">
                <Plus className="w-3.5 h-3.5" /> New Timesheet
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-sm">
              <DialogHeader>
                <DialogTitle>New Timesheet</DialogTitle>
              </DialogHeader>
              <div className="space-y-3 py-2">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Date From</Label>
                    <Input
                      type="date"
                      value={dateStart}
                      onChange={(e) => setDateStart(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Date To</Label>
                    <Input
                      type="date"
                      value={dateEnd}
                      onChange={(e) => setDateEnd(e.target.value)}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label>Location</Label>
                  <Input
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="e.g. Plant 1"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Client</Label>
                  <Input
                    value={client}
                    onChange={(e) => setClient(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>SRF Ref</Label>
                  <Input
                    value={srfRef}
                    onChange={(e) => setSrfRef(e.target.value)}
                  />
                </div>
              </div>
              <DialogFooter>
                <Button
                  disabled={!dateStart || !dateEnd || createMutation.isPending}
                  onClick={() => createMutation.mutate()}
                >
                  Create
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="border rounded-lg divide-y divide-border">
        {isLoading && (
          <div className="p-8 text-center text-sm text-muted-foreground">
            Loading…
          </div>
        )}
        {!isLoading && periods?.length === 0 && (
          <div className="p-8 text-center text-sm text-muted-foreground">
            No timesheets yet.
          </div>
        )}
        {periods?.map((p) => (
          <div
            key={p.id}
            className="w-full flex items-center justify-between px-4 py-3 hover:bg-muted/40 transition-colors"
          >
            <button onClick={() => onOpen(p.id)} className="flex-1 text-left">
              <p className="text-sm font-medium">
                {periodRangeLabel(p.dateStart, p.dateEnd)}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {p.location || "No location set"}
                {p.srfRef ? ` · SRF ${p.srfRef}` : ""}
              </p>
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                if (
                  confirm(
                    `Delete the timesheet for ${periodRangeLabel(p.dateStart, p.dateEnd)}? This can't be undone.`,
                  )
                ) {
                  deleteMutation.mutate(p.id);
                }
              }}
              title="Delete timesheet"
              className="text-muted-foreground hover:text-destructive transition-colors p-1.5 shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── One editable row per date ──────────────────────────────────────── */
const NORMAL_HOURS_THRESHOLD = 8;
const LUNCH_HOURS = 1; // deducted from the elapsed Time In–Time Out span before applying the normal-hours threshold
const SATURDAY_OT_CUTOFF_MINUTES = 14 * 60 + 30; // 2:30 PM

function computeHours(
  timeIn: string | null,
  timeOut: string | null,
  isSunOrPh: boolean,
  saturday: boolean,
): {
  normalHours: string | null;
  normalOtHours: string | null;
  sunPhOtHours: string | null;
} {
  if (!timeIn || !timeOut) {
    return { normalHours: null, normalOtHours: null, sunPhOtHours: null };
  }
  const [inH, inM] = timeIn.split(":").map(Number);
  const [outH, outM] = timeOut.split(":").map(Number);
  const inMin = inH * 60 + inM;
  let outMin = outH * 60 + outM;
  if (outMin < inMin) outMin += 24 * 60; // shift crosses midnight

  if (isSunOrPh) {
    const elapsedHours = (outMin - inMin) / 60;
    const workedHours = Math.max(elapsedHours - LUNCH_HOURS, 0);
    return {
      normalHours: "0.00",
      normalOtHours: "0.00",
      sunPhOtHours: workedHours.toFixed(2),
    };
  }

  if (saturday) {
    // Normal hours only count up to 2:30 PM. Starting after 2:30 PM
    // means zero minutes fall before the cutoff, so the whole shift
    // becomes OT — matching "if start work after 2:30 PM, directly OT".
    const beforeCutoffMin = Math.max(
      0,
      Math.min(outMin, SATURDAY_OT_CUTOFF_MINUTES) - inMin,
    );
    const afterCutoffMin = Math.max(
      0,
      outMin - Math.max(inMin, SATURDAY_OT_CUTOFF_MINUTES),
    );
    const beforeCutoffHours = beforeCutoffMin / 60;
    const afterCutoffHours = afterCutoffMin / 60;
    const workedBeforeCutoff = Math.max(beforeCutoffHours - LUNCH_HOURS, 0);
    const normal = Math.min(workedBeforeCutoff, NORMAL_HOURS_THRESHOLD);
    const ot =
      Math.max(workedBeforeCutoff - NORMAL_HOURS_THRESHOLD, 0) +
      afterCutoffHours;
    return {
      normalHours: normal.toFixed(2),
      normalOtHours: ot.toFixed(2),
      sunPhOtHours: "0.00",
    };
  }

  const elapsedHours = (outMin - inMin) / 60;
  const workedHours = Math.max(elapsedHours - LUNCH_HOURS, 0);
  const normal = Math.min(workedHours, NORMAL_HOURS_THRESHOLD);
  const ot = Math.max(workedHours - NORMAL_HOURS_THRESHOLD, 0);
  return {
    normalHours: normal.toFixed(2),
    normalOtHours: ot.toFixed(2),
    sunPhOtHours: "0.00",
  };
}

function EntryRow({
  date,
  entry,
  onSave,
}: {
  date: string;
  entry?: TimesheetEntry;
  onSave: (
    patch: Partial<Omit<TimesheetEntry, "id" | "periodId" | "date">>,
  ) => void;
}) {
  const sunday = isSunday(date);
  const saturday = isSaturday(date);
  const holidayName = knownHolidayName(date);
  const defaultRemark = holidayName ? holidayName : sunday ? "Sunday" : "";

  // Local state, seeded once from the entry when this row first mounts,
  // is the source of truth for every calculation from then on — never
  // re-derived from the entry prop afterward. That's deliberate: reading
  // from the entry prop mid-interaction meant a calculation could run
  // against a value the server hadn't finished saving yet (e.g. checking
  // PH then immediately typing Time In, before the PH save round-tripped),
  // silently falling back to the wrong day type. Local state updates
  // synchronously on every keystroke and toggle, so it's always current
  // regardless of network timing.
  const [timeIn, setTimeIn] = useState(entry?.timeIn ?? "");
  const [timeOut, setTimeOut] = useState(entry?.timeOut ?? "");
  const [isPh, setIsPh] = useState(entry?.isPublicHoliday ?? !!holidayName);

  function handleTimeChange(field: "timeIn" | "timeOut", value: string) {
    const newTimeIn = field === "timeIn" ? value : timeIn;
    const newTimeOut = field === "timeOut" ? value : timeOut;
    if (field === "timeIn") setTimeIn(value);
    else setTimeOut(value);
    const hours = computeHours(
      newTimeIn || null,
      newTimeOut || null,
      sunday || isPh,
      saturday,
    );
    onSave({ [field]: value || null, ...hours });
  }

  function handlePhToggle(checked: boolean) {
    setIsPh(checked);
    const hours = computeHours(
      timeIn || null,
      timeOut || null,
      sunday || checked,
      saturday,
    );
    onSave({ isPublicHoliday: checked, ...hours });
  }

  return (
    <tr
      className={`border-b border-border/60 ${sunday || isPh ? "bg-amber-50/60" : ""}`}
    >
      <td className="px-2 py-1 text-xs font-medium border-r border-border/60 whitespace-nowrap">
        {dayLabel(date)}
        {sunday && <span className="text-[9px] text-amber-700 ml-1">Sun</span>}
        {!sunday && holidayName && (
          <span className="text-[9px] text-amber-700 ml-1" title={holidayName}>
            PH
          </span>
        )}
      </td>
      <td className="border-r border-border/60 w-24">
        <input
          type="time"
          value={timeIn}
          onChange={(e) => handleTimeChange("timeIn", e.target.value)}
          className="w-full px-1 py-1 text-xs text-center bg-transparent outline-none hover:bg-muted/40 focus:bg-yellow-50 border border-transparent focus:border-input rounded"
        />
      </td>
      <td className="border-r border-border/60 w-24">
        <input
          type="time"
          value={timeOut}
          onChange={(e) => handleTimeChange("timeOut", e.target.value)}
          className="w-full px-1 py-1 text-xs text-center bg-transparent outline-none hover:bg-muted/40 focus:bg-yellow-50 border border-transparent focus:border-input rounded"
        />
      </td>
      <td className="border-r border-border/60 w-14 text-center text-xs tabular-nums text-muted-foreground">
        {entry?.normalHours ?? "—"}
      </td>
      <td className="border-r border-border/60 w-14 text-center text-xs tabular-nums text-muted-foreground">
        {entry?.normalOtHours ?? "—"}
      </td>
      <td className="border-r border-border/60 w-14 text-center text-xs tabular-nums text-muted-foreground">
        {entry?.sunPhOtHours ?? "—"}
      </td>
      <td className="border-r border-border/60 w-10 text-center">
        <input
          type="checkbox"
          checked={isPh}
          onChange={(e) => handlePhToggle(e.target.checked)}
          title={holidayName ?? "Public Holiday"}
        />
      </td>
      <td className="border-r border-border/60">
        <input
          type="text"
          defaultValue={entry?.workDescription ?? ""}
          onBlur={(e) => {
            const v = e.target.value;
            if (v !== (entry?.workDescription ?? ""))
              onSave({ workDescription: v || null });
          }}
          className="w-full px-2 py-1 text-xs bg-transparent outline-none hover:bg-muted/40 focus:bg-yellow-50 border border-transparent focus:border-input rounded"
        />
      </td>
      <td>
        <input
          type="text"
          defaultValue={entry?.endUserSignRemark ?? defaultRemark}
          onBlur={(e) => {
            const v = e.target.value;
            if (v !== (entry?.endUserSignRemark ?? ""))
              onSave({ endUserSignRemark: v || null });
          }}
          className="w-full px-2 py-1 text-xs bg-transparent outline-none hover:bg-muted/40 focus:bg-yellow-50 border border-transparent focus:border-input rounded"
        />
      </td>
    </tr>
  );
}

/* ── The grid for one period ─────────────────────────────────────────── */
function fileSizeLabel(bytes: number | null): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function TimesheetAttachmentsSection({ periodId }: { periodId: number }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: attachments, isLoading } = useQuery({
    queryKey: ["timesheet-attachments", periodId],
    queryFn: () => listTimesheetAttachments(periodId),
  });

  const uploadMutation = useMutation({
    mutationFn: (files: File[]) => uploadTimesheetAttachments(periodId, files),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["timesheet-attachments", periodId],
      });
      toast({ title: "Uploaded" });
    },
    onError: (err: unknown) =>
      toast({
        title: "Upload failed",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteTimesheetAttachment,
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["timesheet-attachments", periodId],
      });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to delete",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  return (
    <div className="border rounded-lg p-3 space-y-2">
      <p className="text-xs font-semibold text-muted-foreground">
        Verified Document
      </p>
      <p className="text-xs text-muted-foreground">
        Print this timesheet, get it signed, then upload a photo or scan here.
        Max 10MB per file.
      </p>

      {isLoading && <p className="text-xs text-muted-foreground">Loading…</p>}

      {attachments && attachments.length > 0 && (
        <div className="space-y-1.5">
          {attachments.map((a) => (
            <div
              key={a.id}
              className="flex items-center justify-between gap-2 border rounded-md px-2.5 py-1.5"
            >
              <a
                href={timesheetAttachmentFileUrl(a.id)}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2 text-xs hover:underline truncate"
              >
                <FileText className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{a.originalName}</span>
                <span className="text-muted-foreground shrink-0">
                  {fileSizeLabel(a.fileSize)}
                </span>
              </a>
              <button
                onClick={() => deleteMutation.mutate(a.id)}
                disabled={deleteMutation.isPending}
                className="text-muted-foreground hover:text-destructive transition-colors shrink-0"
                title="Remove"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,.pdf"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            const files = Array.from(e.target.files);
            e.target.value = "";
            uploadMutation.mutate(files);
          }
        }}
      />
      <Button
        variant="outline"
        size="sm"
        className="gap-1.5"
        disabled={uploadMutation.isPending}
        onClick={() => fileInputRef.current?.click()}
      >
        {uploadMutation.isPending ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <Upload className="w-3.5 h-3.5" />
        )}
        Upload Verified Timesheet
      </Button>
    </div>
  );
}

function PeriodDetail({
  periodId,
  onBack,
}: {
  periodId: number;
  onBack: () => void;
}) {
  const { user } = useManpowerAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["timesheet-period", periodId],
    queryFn: () => getTimesheetPeriod(periodId),
  });
  const { data: contract } = useQuery({
    queryKey: ["my-contract"],
    queryFn: getMyContract,
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["timesheet-period", periodId] });

  const headerMutation = useMutation({
    mutationFn: (patch: Parameters<typeof updateTimesheetPeriod>[1]) =>
      updateTimesheetPeriod(periodId, patch),
    onSuccess: invalidate,
    onError: (err: unknown) =>
      toast({
        title: "Failed to save",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  const entryMutation = useMutation({
    mutationFn: ({
      date,
      patch,
    }: {
      date: string;
      patch: Parameters<typeof upsertTimesheetEntry>[2];
    }) => upsertTimesheetEntry(periodId, date, patch),
    onSuccess: invalidate,
    onError: (err: unknown) =>
      toast({
        title: "Failed to save entry",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  const dates = useMemo(
    () => (data ? datesBetween(data.dateStart, data.dateEnd) : []),
    [data],
  );
  const entryByDate = useMemo(() => {
    const map = new Map<string, TimesheetEntry>();
    data?.entries.forEach((e) => map.set(e.date, e));
    return map;
  }, [data]);

  const totals = useMemo(() => {
    let workingDays = 0;
    let normalOt = 0;
    let sunPhOt = 0;
    data?.entries.forEach((e) => {
      if (e.timeIn || e.timeOut || e.normalHours) workingDays += 1;
      normalOt += Number(e.normalOtHours) || 0;
      sunPhOt += Number(e.sunPhOtHours) || 0;
    });
    return { workingDays, normalOt, sunPhOt };
  }, [data]);

  if (isLoading || !data) {
    return (
      <div className="p-8 flex items-center justify-center text-sm text-muted-foreground gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading…
      </div>
    );
  }

  return (
    <div className="p-4 max-w-5xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to my timesheets
        </button>
        <Button
          size="sm"
          className="gap-1.5"
          onClick={() => printArea("manpower-timesheet")}
        >
          <Printer className="w-3.5 h-3.5" />
          Print / Save PDF
        </Button>
      </div>

      <div className="border rounded-lg p-3 grid grid-cols-2 gap-x-6 gap-y-2 text-xs">
        <div>
          <span className="text-muted-foreground">Name: </span>
          <span className="font-medium">{user?.name}</span>
        </div>
        <div>
          <span className="text-muted-foreground">Location: </span>
          <input
            defaultValue={data.location ?? ""}
            onBlur={(e) => {
              if (e.target.value !== (data.location ?? ""))
                headerMutation.mutate({ location: e.target.value || null });
            }}
            className="bg-transparent outline-none border-b border-transparent focus:border-input"
          />
        </div>
        <div>
          <span className="text-muted-foreground">Position: </span>
          <span className="font-medium">{user?.position || "—"}</span>
        </div>
        <div>
          <span className="text-muted-foreground">Client: </span>
          <input
            defaultValue={data.client ?? ""}
            onBlur={(e) => {
              if (e.target.value !== (data.client ?? ""))
                headerMutation.mutate({ client: e.target.value || null });
            }}
            className="bg-transparent outline-none border-b border-transparent focus:border-input"
          />
        </div>
        <div>
          <span className="text-muted-foreground">Date Start: </span>
          {data.dateStart}
        </div>
        <div>
          <span className="text-muted-foreground">SRF Ref: </span>
          <input
            defaultValue={data.srfRef ?? ""}
            onBlur={(e) => {
              if (e.target.value !== (data.srfRef ?? ""))
                headerMutation.mutate({ srfRef: e.target.value || null });
            }}
            className="bg-transparent outline-none border-b border-transparent focus:border-input"
          />
        </div>
        <div>
          <span className="text-muted-foreground">Date End: </span>
          {data.dateEnd}
        </div>
        {contract?.ctrNumber && (
          <div>
            <span className="text-muted-foreground">Contract No: </span>
            {contract.ctrNumber}
          </div>
        )}
      </div>

      <div className="border rounded-lg overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead className="bg-muted/50">
            <tr>
              <th className="px-2 py-1.5 border-b border-r border-border text-left">
                Date
              </th>
              <th className="px-2 py-1.5 border-b border-r border-border">
                Time In
              </th>
              <th className="px-2 py-1.5 border-b border-r border-border">
                Time Out
              </th>
              <th className="px-2 py-1.5 border-b border-r border-border">
                Normal Hours
              </th>
              <th className="px-2 py-1.5 border-b border-r border-border">
                Normal OT Hours
              </th>
              <th className="px-2 py-1.5 border-b border-r border-border">
                Sun/PH OT Hours
              </th>
              <th
                className="px-2 py-1.5 border-b border-r border-border"
                title="Public Holiday"
              >
                PH
              </th>
              <th className="px-2 py-1.5 border-b border-r border-border text-left">
                Work Description
              </th>
              <th className="px-2 py-1.5 border-b border-border text-left">
                Sign &amp; Remark
              </th>
            </tr>
          </thead>
          <tbody>
            {dates.map((date) => (
              <EntryRow
                key={date}
                date={date}
                entry={entryByDate.get(date)}
                onSave={(patch) => entryMutation.mutate({ date, patch })}
              />
            ))}
          </tbody>
        </table>
      </div>

      <div className="border rounded-lg p-3 grid grid-cols-3 gap-4 text-xs">
        <div>
          <span className="text-muted-foreground">Total Working (Days): </span>
          <span className="font-semibold">{totals.workingDays}</span>
        </div>
        <div>
          <span className="text-muted-foreground">
            Total Normal Overtime (Hours):{" "}
          </span>
          <span className="font-semibold">{totals.normalOt.toFixed(2)}</span>
        </div>
        <div>
          <span className="text-muted-foreground">
            Total Sun &amp; PH Overtime (Hours):{" "}
          </span>
          <span className="font-semibold">{totals.sunPhOt.toFixed(2)}</span>
        </div>
      </div>

      <TimesheetAttachmentsSection periodId={periodId} />

      <div className="manpower-timesheet-print-area">
        <ManpowerTimesheetDocument
          period={data}
          entries={data.entries}
          name={user?.name ?? ""}
          position={user?.position ?? null}
        />
      </div>
    </div>
  );
}

export default function ManpowerTimesheet() {
  const [openPeriodId, setOpenPeriodId] = useState<number | null>(null);
  if (openPeriodId) {
    return (
      <PeriodDetail
        periodId={openPeriodId}
        onBack={() => setOpenPeriodId(null)}
      />
    );
  }
  return <PeriodList onOpen={setOpenPeriodId} />;
}
