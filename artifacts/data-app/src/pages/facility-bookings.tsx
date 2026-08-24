import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Pencil,
  Trash2,
  Search,
  X,
  CalendarCheck,
  ChevronUp,
  ChevronDown,
  AlertTriangle,
  Check,
  Ban,
  Settings2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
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
import { useAuth } from "@/components/auth-provider";
import {
  MultiSelectFilter,
  matchesFilter,
} from "@/components/multi-select-filter";
import {
  RESOURCE_TYPES,
  RESOURCE_TYPE_LABELS,
  BOOKING_STATUSES,
  listResources,
  createResource,
  updateResource,
  deleteResource,
  listBookings,
  createBooking,
  updateBooking,
  deleteBooking,
  listFormTemplates,
  createFormSubmission,
  bookingsOverlap,
  bookingBlocks,
  bookingPhase,
  bookingStart,
  nowStamp,
  type FacilityResource,
  type Booking,
  type BookingStatus,
  type ResourceType,
  type FormFieldDef,
} from "@/lib/facility-api";

/**
 * Facility Management → Booking System, for facilities, transport and
 * equipment.
 *
 * One register over all three resource kinds: they are each "a named thing
 * that can only be in one place at a time", the clash rule is identical, and
 * a combined view is what people actually want to read.
 *
 * The table follows the SRF register's pattern — dense grid, frozen header
 * and running-number column, summary cards that double as filters, column
 * filter popovers, row tints carrying state.
 *
 * The clash check runs twice on purpose: here as you type, so the form warns
 * before you submit, and again on the server, which is what actually enforces
 * it. Both call `bookingsOverlap`, so they cannot disagree about what a clash
 * is. The client-side one is a courtesy — a stale list would miss a booking
 * made a second ago, which is exactly why the server still checks.
 */

const todayIso = () => new Date().toISOString().slice(0, 10);

const STATUS_STYLES: Record<BookingStatus, string> = {
  Pending: "bg-amber-100 text-amber-800 dark:bg-amber-400/20 dark:text-amber-200",
  Approved:
    "bg-emerald-100 text-emerald-800 dark:bg-emerald-400/20 dark:text-emerald-200",
  Rejected: "bg-red-100 text-red-800 dark:bg-red-400/20 dark:text-red-200",
  Cancelled: "bg-muted text-muted-foreground",
  Completed: "bg-sky-100 text-sky-800 dark:bg-sky-400/20 dark:text-sky-200",
};

const TYPE_STYLES: Record<ResourceType, string> = {
  facility:
    "bg-violet-100 text-violet-800 dark:bg-violet-400/20 dark:text-violet-200",
  transport: "bg-sky-100 text-sky-800 dark:bg-sky-400/20 dark:text-sky-200",
  equipment:
    "bg-amber-100 text-amber-800 dark:bg-amber-400/20 dark:text-amber-200",
};

const PENDING_TINT = "bg-amber-50 dark:bg-amber-500/10";
const ACTIVE_TINT = "bg-emerald-50 dark:bg-emerald-500/10";
const DEAD_TINT = "bg-muted/50";

function Pill({ className, children }: { className: string; children: string }) {
  return (
    <span
      className={`inline-block px-1.5 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap ${className}`}
    >
      {children}
    </span>
  );
}

function SummaryCard({
  label,
  hint,
  value,
  accent,
  tone,
  active,
  onClick,
}: {
  label: string;
  hint: string;
  value: number | string;
  accent: string;
  tone: string;
  active: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      aria-pressed={onClick ? active : undefined}
      title={
        onClick
          ? `${hint} — click to ${active ? "clear this filter" : "show only these"}`
          : hint
      }
      className={`group flex items-center gap-2 rounded-md border bg-card pl-0 pr-3 py-1.5 min-w-[150px] text-left transition-colors ${
        onClick ? "hover:bg-muted/40" : "cursor-default"
      } ${active ? "border-primary ring-1 ring-primary bg-primary/5" : "border-border"}`}
    >
      <span className={`w-1 self-stretch rounded-l-md ${accent}`} />
      <div className="pl-1 flex-1">
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground leading-none flex items-center gap-1">
          {label}
          {active && <X className="w-2.5 h-2.5 text-primary" />}
        </div>
        <div className={`text-base font-semibold leading-tight ${tone}`}>
          {value}
        </div>
      </div>
    </button>
  );
}

function HeaderFilter({
  active,
  label,
  children,
}: {
  active: boolean;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`shrink-0 p-0.5 rounded hover:bg-muted transition-colors ${active ? "text-primary" : "text-muted-foreground/60"}`}
          title={`Filter ${label}`}
        >
          <ChevronDown className="w-3 h-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-2" align="start">
        <div className="text-[11px] font-semibold text-muted-foreground pb-1.5">
          {label}
        </div>
        {children}
      </PopoverContent>
    </Popover>
  );
}

function LegendSwatch({ className, label }: { className: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap">
      <span className={`w-3 h-3 rounded-sm border border-border ${className}`} />
      {label}
    </span>
  );
}

interface BookingForm {
  resourceId: string;
  purpose: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  pickupLocation: string;
  dropoffLocation: string;
  passengers: string;
  department: string;
  status: BookingStatus;
  remark: string;
}

function emptyBookingForm(): BookingForm {
  return {
    resourceId: "",
    purpose: "",
    startDate: todayIso(),
    startTime: "09:00",
    endDate: todayIso(),
    endTime: "10:00",
    pickupLocation: "",
    dropoffLocation: "",
    passengers: "",
    department: "",
    status: "Pending",
    remark: "",
  };
}

interface ResourceForm {
  name: string;
  resourceType: ResourceType;
  identifier: string;
  location: string;
  capacity: string;
  description: string;
  active: boolean;
}

function emptyResourceForm(): ResourceForm {
  return {
    name: "",
    resourceType: "facility",
    identifier: "",
    location: "",
    capacity: "",
    description: "",
    active: true,
  };
}

type CardFilter = "pending" | "approved" | "upcoming" | "active" | null;

export default function FacilityBookingsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  const now = nowStamp();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [typeFilter, setTypeFilter] = useState<string[]>([]);
  const [resourceFilter, setResourceFilter] = useState<string[]>([]);
  const [requesterFilter, setRequesterFilter] = useState<string[]>([]);
  const [purposeFilter, setPurposeFilter] = useState("");
  const [cardFilter, setCardFilter] = useState<CardFilter>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const [bookingOpen, setBookingOpen] = useState(false);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [form, setForm] = useState<BookingForm>(emptyBookingForm());
  /** The booking form template chosen alongside, and its answers. */
  const [attachTemplateId, setAttachTemplateId] = useState<string>("");
  const [attachValues, setAttachValues] = useState<Record<string, unknown>>({});

  const [resourcesOpen, setResourcesOpen] = useState(false);
  const [editingResource, setEditingResource] =
    useState<FacilityResource | null>(null);
  const [resourceForm, setResourceForm] = useState<ResourceForm>(
    emptyResourceForm(),
  );
  const [pendingDelete, setPendingDelete] = useState<Booking | null>(null);

  const { data: resources } = useQuery({
    queryKey: ["facility-resources"],
    queryFn: listResources,
  });
  const { data: bookings, isLoading } = useQuery({
    queryKey: ["facility-bookings"],
    queryFn: listBookings,
  });
  const { data: templates } = useQuery({
    queryKey: ["facility-form-templates"],
    queryFn: listFormTemplates,
  });

  const allResources = useMemo(() => resources ?? [], [resources]);
  const allBookings = useMemo(() => bookings ?? [], [bookings]);
  const bookingForms = useMemo(
    () =>
      (templates ?? []).filter(
        (t) => t.isBookingForm && t.status === "Published",
      ),
    [templates],
  );
  const attachTemplate = bookingForms.find(
    (t) => String(t.id) === attachTemplateId,
  );

  const resourceById = useMemo(
    () => new Map(allResources.map((r) => [r.id, r])),
    [allResources],
  );

  const canDelete = user?.role === "super_admin";

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["facility-bookings"] });
    queryClient.invalidateQueries({ queryKey: ["facility-resources"] });
  };

  function failed(err: unknown, title: string) {
    toast({
      title,
      description: err instanceof Error ? err.message : String(err),
      variant: "destructive",
    });
  }

  /* ── Clash warning, shown while the form is open ─────────────────── */
  const clash = useMemo(() => {
    const resourceId = Number(form.resourceId);
    if (!Number.isInteger(resourceId) || !resourceId) return null;
    if (!bookingBlocks(form.status)) return null;
    const candidate = {
      startDate: form.startDate,
      startTime: form.startTime,
      endDate: form.endDate,
      endTime: form.endTime,
    };
    if (bookingStart(candidate) >= `${form.endDate}T${form.endTime}`) return null;
    return (
      allBookings.find(
        (b) =>
          b.resourceId === resourceId &&
          b.id !== editingBooking?.id &&
          bookingBlocks(b.status) &&
          bookingsOverlap(b, candidate),
      ) ?? null
    );
  }, [form, allBookings, editingBooking]);

  const invalidRange =
    `${form.endDate}T${form.endTime}` <= `${form.startDate}T${form.startTime}`;

  const bookingPayload = (formSubmissionId: number | null) => ({
    resourceId: Number(form.resourceId),
    purpose: form.purpose.trim(),
    startDate: form.startDate,
    startTime: form.startTime,
    endDate: form.endDate,
    endTime: form.endTime,
    pickupLocation: form.pickupLocation.trim() || null,
    dropoffLocation: form.dropoffLocation.trim() || null,
    passengers: form.passengers.trim() ? Number(form.passengers) : null,
    department: form.department.trim() || null,
    status: form.status,
    remark: form.remark.trim() || null,
    formSubmissionId,
  });

  const saveBooking = useMutation({
    mutationFn: async () => {
      // The attached e-form is submitted first: the booking stores its id, so
      // it has to exist before the booking row does. Editing keeps whatever
      // form was already attached rather than re-submitting it.
      let submissionId = editingBooking?.formSubmissionId ?? null;
      if (!editingBooking && attachTemplate) {
        const submission = await createFormSubmission({
          templateId: attachTemplate.id,
          values: attachValues,
        });
        submissionId = submission.id;
      }
      return editingBooking
        ? updateBooking(editingBooking.id, bookingPayload(submissionId))
        : createBooking(bookingPayload(submissionId));
    },
    onSuccess: () => {
      invalidate();
      queryClient.invalidateQueries({ queryKey: ["facility-form-templates"] });
      setBookingOpen(false);
      toast({ title: editingBooking ? "Booking updated" : "Booking created" });
    },
    onError: (err: unknown) => failed(err, "Failed to save booking"),
  });

  const setStatus = useMutation({
    mutationFn: ({ booking, status }: { booking: Booking; status: BookingStatus }) =>
      updateBooking(booking.id, { status }),
    onSuccess: (_d, v) => {
      invalidate();
      toast({ title: `Booking ${v.status.toLowerCase()}` });
    },
    onError: (err: unknown) => failed(err, "Failed to update booking"),
  });

  const removeBooking = useMutation({
    mutationFn: (b: Booking) => deleteBooking(b.id),
    onSuccess: () => {
      invalidate();
      setPendingDelete(null);
      toast({ title: "Booking deleted" });
    },
    onError: (err: unknown) => failed(err, "Failed to delete"),
  });

  const saveResource = useMutation({
    mutationFn: () => {
      const payload = {
        name: resourceForm.name.trim(),
        resourceType: resourceForm.resourceType,
        identifier: resourceForm.identifier.trim() || null,
        location: resourceForm.location.trim() || null,
        capacity: resourceForm.capacity.trim()
          ? Number(resourceForm.capacity)
          : null,
        description: resourceForm.description.trim() || null,
        active: resourceForm.active,
      };
      return editingResource
        ? updateResource(editingResource.id, payload)
        : createResource(payload);
    },
    onSuccess: () => {
      invalidate();
      setEditingResource(null);
      setResourceForm(emptyResourceForm());
      toast({ title: editingResource ? "Resource updated" : "Resource added" });
    },
    onError: (err: unknown) => failed(err, "Failed to save resource"),
  });

  const removeResource = useMutation({
    mutationFn: (r: FacilityResource) => deleteResource(r.id),
    onSuccess: () => {
      invalidate();
      toast({ title: "Resource deleted" });
    },
    onError: (err: unknown) => failed(err, "Failed to delete resource"),
  });

  function openNewBooking() {
    setEditingBooking(null);
    setForm(emptyBookingForm());
    setAttachTemplateId("");
    setAttachValues({});
    setBookingOpen(true);
  }

  function openEditBooking(b: Booking) {
    setEditingBooking(b);
    setForm({
      resourceId: String(b.resourceId),
      purpose: b.purpose,
      startDate: b.startDate,
      startTime: b.startTime,
      endDate: b.endDate,
      endTime: b.endTime,
      pickupLocation: b.pickupLocation ?? "",
      dropoffLocation: b.dropoffLocation ?? "",
      passengers: b.passengers == null ? "" : String(b.passengers),
      department: b.department ?? "",
      status: b.status,
      remark: b.remark ?? "",
    });
    setAttachTemplateId("");
    setAttachValues({});
    setBookingOpen(true);
  }

  const selectedResource = resourceById.get(Number(form.resourceId));

  /* ── Counts, over the whole register ─────────────────────────────── */
  const summary = useMemo(
    () => ({
      total: allBookings.length,
      pending: allBookings.filter((b) => b.status === "Pending").length,
      approved: allBookings.filter((b) => b.status === "Approved").length,
      upcoming: allBookings.filter(
        (b) => bookingBlocks(b.status) && bookingPhase(b, now) === "upcoming",
      ).length,
      active: allBookings.filter(
        (b) => bookingBlocks(b.status) && bookingPhase(b, now) === "active",
      ).length,
      resources: allResources.filter((r) => r.active).length,
    }),
    [allBookings, allResources, now],
  );

  const requesterOptions = useMemo(
    () =>
      [
        ...new Set(
          allBookings.map((b) => b.requestedBy?.trim()).filter(Boolean) as string[],
        ),
      ]
        .sort((a, b) => a.localeCompare(b))
        .map((r) => ({ value: r, label: r })),
    [allBookings],
  );

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return allBookings
      .filter((b) => {
        switch (cardFilter) {
          case "pending":
            return b.status === "Pending";
          case "approved":
            return b.status === "Approved";
          case "upcoming":
            return bookingBlocks(b.status) && bookingPhase(b, now) === "upcoming";
          case "active":
            return bookingBlocks(b.status) && bookingPhase(b, now) === "active";
          default:
            return true;
        }
      })
      .filter((b) => matchesFilter(statusFilter, b.status))
      .filter((b) =>
        matchesFilter(typeFilter, resourceById.get(b.resourceId)?.resourceType),
      )
      .filter((b) => matchesFilter(resourceFilter, String(b.resourceId)))
      .filter((b) => matchesFilter(requesterFilter, b.requestedBy?.trim() || null))
      .filter(
        (b) =>
          !purposeFilter.trim() ||
          b.purpose.toLowerCase().includes(purposeFilter.trim().toLowerCase()),
      )
      .filter((b) => {
        if (!needle) return true;
        const resource = resourceById.get(b.resourceId);
        return [
          resource?.name,
          resource?.identifier,
          resource?.location,
          b.purpose,
          b.startDate,
          b.endDate,
          b.pickupLocation,
          b.dropoffLocation,
          b.department,
          b.status,
          b.remark,
          b.requestedBy,
          b.decidedBy,
        ]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(needle));
      })
      .sort((a, b) => {
        const cmp = bookingStart(a).localeCompare(bookingStart(b)) || a.id - b.id;
        return sortDir === "asc" ? cmp : -cmp;
      });
  }, [
    allBookings,
    resourceById,
    cardFilter,
    statusFilter,
    typeFilter,
    resourceFilter,
    requesterFilter,
    purposeFilter,
    search,
    sortDir,
    now,
  ]);

  const filtersActive =
    !!search ||
    cardFilter !== null ||
    statusFilter.length > 0 ||
    typeFilter.length > 0 ||
    resourceFilter.length > 0 ||
    requesterFilter.length > 0 ||
    !!purposeFilter;

  function clearFilters() {
    setSearch("");
    setCardFilter(null);
    setStatusFilter([]);
    setTypeFilter([]);
    setResourceFilter([]);
    setRequesterFilter([]);
    setPurposeFilter("");
  }

  const attachMissing = (attachTemplate?.fields ?? []).filter(
    (f: FormFieldDef) => {
      if (!f.required) return false;
      const v = attachValues[f.key];
      if (f.type === "checkbox") return v === undefined || v === null;
      return v === undefined || v === null || String(v).trim() === "";
    },
  );

  const canSaveBooking =
    !!form.resourceId &&
    !!form.purpose.trim() &&
    !invalidRange &&
    attachMissing.length === 0 &&
    !saveBooking.isPending;

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2">
            <CalendarCheck className="h-5 w-5" /> Booking System
          </h1>
          <p className="text-muted-foreground">
            Facilities, transport and equipment — one register, one clash rule.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            className="gap-1.5"
            onClick={() => setResourcesOpen(true)}
          >
            <Settings2 className="h-4 w-4" /> Resources
          </Button>
          <Button
            onClick={openNewBooking}
            className="gap-1.5"
            disabled={summary.resources === 0}
            title={
              summary.resources === 0
                ? "Add a bookable resource first"
                : undefined
            }
          >
            <Plus className="h-4 w-4" /> New Booking
          </Button>
        </div>
      </div>

      {summary.resources === 0 && (
        <div className="rounded-md border border-amber-300 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-500/10 px-3 py-2 text-sm">
          Nothing is bookable yet. Add a meeting room, vehicle or piece of
          equipment under <span className="font-medium">Resources</span> first.
        </div>
      )}

      <div className="border rounded-lg bg-card">
        <div className="px-3 py-2 border-b flex flex-wrap items-stretch gap-2">
          <SummaryCard
            label="Bookings"
            hint="Every booking in the register"
            value={summary.total}
            accent="bg-slate-400"
            tone="text-foreground"
            active={false}
          />
          <SummaryCard
            label="Pending"
            hint="Awaiting a decision — already holding the slot"
            value={summary.pending}
            accent="bg-amber-400"
            tone="text-amber-700 dark:text-amber-300"
            active={cardFilter === "pending"}
            onClick={() =>
              setCardFilter((c) => (c === "pending" ? null : "pending"))
            }
          />
          <SummaryCard
            label="Approved"
            hint="Confirmed bookings"
            value={summary.approved}
            accent="bg-emerald-500"
            tone="text-emerald-700 dark:text-emerald-300"
            active={cardFilter === "approved"}
            onClick={() =>
              setCardFilter((c) => (c === "approved" ? null : "approved"))
            }
          />
          <SummaryCard
            label="In Use Now"
            hint="Running right now"
            value={summary.active}
            accent="bg-sky-500"
            tone="text-sky-700 dark:text-sky-300"
            active={cardFilter === "active"}
            onClick={() =>
              setCardFilter((c) => (c === "active" ? null : "active"))
            }
          />
          <SummaryCard
            label="Upcoming"
            hint="Not started yet and still holding the slot"
            value={summary.upcoming}
            accent="bg-indigo-400"
            tone="text-indigo-700 dark:text-indigo-300"
            active={cardFilter === "upcoming"}
            onClick={() =>
              setCardFilter((c) => (c === "upcoming" ? null : "upcoming"))
            }
          />
          <SummaryCard
            label="Resources"
            hint="Bookable resources currently active"
            value={summary.resources}
            accent="bg-violet-400"
            tone="text-violet-700 dark:text-violet-300"
            active={false}
          />
        </div>

        <div className="px-3 py-2 border-b flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search across all columns..."
              className="pl-7 h-7 text-xs"
            />
          </div>
          <MultiSelectFilter
            label="Status"
            className="h-7 text-xs w-[170px]"
            selected={statusFilter}
            onChange={setStatusFilter}
            options={BOOKING_STATUSES.map((s) => ({ value: s, label: s }))}
          />
          <MultiSelectFilter
            label="Type"
            className="h-7 text-xs w-[170px]"
            selected={typeFilter}
            onChange={setTypeFilter}
            options={RESOURCE_TYPES.map((t) => ({
              value: t,
              label: RESOURCE_TYPE_LABELS[t],
            }))}
          />
          <MultiSelectFilter
            label="Resource"
            className="h-7 text-xs w-[190px]"
            selected={resourceFilter}
            onChange={setResourceFilter}
            options={allResources.map((r) => ({
              value: String(r.id),
              label: r.name,
            }))}
          />
          <div className="hidden xl:flex items-center gap-3 text-[10px] text-muted-foreground shrink-0 ml-auto">
            <LegendSwatch className={PENDING_TINT} label="Pending" />
            <LegendSwatch className={ACTIVE_TINT} label="In use now" />
            <LegendSwatch className={DEAD_TINT} label="Cancelled / rejected" />
          </div>
          {filtersActive && (
            <button
              onClick={clearFilters}
              className="text-xs text-muted-foreground hover:text-primary flex items-center gap-1 shrink-0"
            >
              <X className="w-3 h-3" /> Clear filters
            </button>
          )}
        </div>

        <div className="overflow-auto max-h-[calc(100vh-24rem)]">
          <table className="w-full text-[11px] border-collapse [&_th]:border-r [&_th]:border-border/60 [&_td]:border-r [&_td]:border-border/60">
            <thead className="sticky top-0 z-20 bg-muted shadow-[0_1px_0_0_hsl(var(--border))]">
              <tr className="border-b border-border bg-muted">
                <th
                  onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
                  className="text-center px-2 py-2 font-semibold text-muted-foreground sticky left-0 bg-muted z-10 cursor-pointer select-none hover:bg-muted/80 w-10"
                  title="Sort by start"
                >
                  <span className="flex items-center justify-center gap-1">
                    No{" "}
                    {sortDir === "asc" ? (
                      <ChevronUp className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                  </span>
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[160px]">
                  <div className="flex items-center gap-1">
                    <span>Resource</span>
                    <HeaderFilter
                      active={resourceFilter.length > 0}
                      label="Resource"
                    >
                      <MultiSelectFilter
                        label="Resource"
                        className="w-full"
                        selected={resourceFilter}
                        onChange={setResourceFilter}
                        options={allResources.map((r) => ({
                          value: String(r.id),
                          label: r.name,
                        }))}
                      />
                    </HeaderFilter>
                  </div>
                </th>
                <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                  <div className="flex items-center justify-center gap-1">
                    <span>Type</span>
                    <HeaderFilter active={typeFilter.length > 0} label="Type">
                      <MultiSelectFilter
                        label="Type"
                        className="w-full"
                        selected={typeFilter}
                        onChange={setTypeFilter}
                        options={RESOURCE_TYPES.map((t) => ({
                          value: t,
                          label: RESOURCE_TYPE_LABELS[t],
                        }))}
                      />
                    </HeaderFilter>
                  </div>
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[200px]">
                  <div className="flex items-center gap-1">
                    <span>Purpose</span>
                    <HeaderFilter active={!!purposeFilter} label="Purpose">
                      <Input
                        value={purposeFilter}
                        onChange={(e) => setPurposeFilter(e.target.value)}
                        placeholder="Filter…"
                        className="h-7 w-full text-xs px-2"
                        autoFocus
                      />
                    </HeaderFilter>
                  </div>
                </th>
                <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                  From
                </th>
                <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                  To
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[150px]">
                  Route / Location
                </th>
                <th className="text-center px-2 py-2 font-semibold text-muted-foreground w-16">
                  Pax
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[120px]">
                  Department
                </th>
                <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                  <div className="flex items-center justify-center gap-1">
                    <span>Status</span>
                    <HeaderFilter active={statusFilter.length > 0} label="Status">
                      <MultiSelectFilter
                        label="Status"
                        className="w-full"
                        selected={statusFilter}
                        onChange={setStatusFilter}
                        options={BOOKING_STATUSES.map((s) => ({
                          value: s,
                          label: s,
                        }))}
                      />
                    </HeaderFilter>
                  </div>
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                  <div className="flex items-center gap-1">
                    <span>Requested By</span>
                    <HeaderFilter
                      active={requesterFilter.length > 0}
                      label="Requested By"
                    >
                      <MultiSelectFilter
                        label="Requested By"
                        className="w-full"
                        selected={requesterFilter}
                        onChange={setRequesterFilter}
                        options={requesterOptions}
                      />
                    </HeaderFilter>
                  </div>
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                  Decided By
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[160px]">
                  Remark
                </th>
                <th className="text-center px-2 py-2 font-semibold text-muted-foreground w-28 border-r-0">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={14} className="text-center text-muted-foreground py-8 border-r-0">
                    Loading…
                  </td>
                </tr>
              )}
              {!isLoading && rows.length === 0 && (
                <tr>
                  <td colSpan={14} className="text-center text-muted-foreground py-8 border-r-0">
                    {filtersActive
                      ? "No bookings match these filters."
                      : "No bookings made yet."}
                  </td>
                </tr>
              )}
              {rows.map((b, i) => {
                const resource = resourceById.get(b.resourceId);
                const phase = bookingPhase(b, now);
                const tint =
                  b.status === "Cancelled" || b.status === "Rejected"
                    ? DEAD_TINT
                    : bookingBlocks(b.status) && phase === "active"
                      ? ACTIVE_TINT
                      : b.status === "Pending"
                        ? PENDING_TINT
                        : "";
                const zebra = tint || (i % 2 ? "bg-muted/20" : "");
                return (
                  <tr
                    key={b.id}
                    className={`border-b border-border/60 align-top hover:bg-muted/40 ${zebra}`}
                  >
                    <td
                      className={`px-2 py-1.5 text-center text-muted-foreground sticky left-0 z-10 ${tint || (i % 2 ? "bg-muted/20" : "bg-card")}`}
                    >
                      {i + 1}
                    </td>
                    <td className="px-2 py-1.5 font-medium">
                      {resource?.name ?? (
                        <span className="text-muted-foreground">Unknown</span>
                      )}
                      {resource?.identifier && (
                        <span className="ml-1 text-muted-foreground font-normal">
                          ({resource.identifier})
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      {resource ? (
                        <Pill className={TYPE_STYLES[resource.resourceType]}>
                          {RESOURCE_TYPE_LABELS[resource.resourceType]}
                        </Pill>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      <span className="block whitespace-normal leading-tight max-w-[320px]">
                        {b.purpose}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-center whitespace-nowrap">
                      {b.startDate}
                      <span className="text-muted-foreground"> {b.startTime}</span>
                    </td>
                    <td className="px-2 py-1.5 text-center whitespace-nowrap">
                      {b.endDate}
                      <span className="text-muted-foreground"> {b.endTime}</span>
                    </td>
                    <td className="px-2 py-1.5">
                      {b.pickupLocation || b.dropoffLocation ? (
                        <span className="block whitespace-normal leading-tight max-w-[240px]">
                          {b.pickupLocation || "?"} → {b.dropoffLocation || "?"}
                        </span>
                      ) : resource?.location ? (
                        <span className="text-muted-foreground">
                          {resource.location}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-center tabular-nums">
                      {b.passengers ?? (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 whitespace-nowrap">
                      {b.department || (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <Pill className={STATUS_STYLES[b.status]}>{b.status}</Pill>
                    </td>
                    <td className="px-2 py-1.5 whitespace-nowrap">
                      {b.requestedBy || (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 whitespace-nowrap">
                      {b.decidedBy || (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      {b.remark ? (
                        <span className="block whitespace-normal leading-tight max-w-[240px]">
                          {b.remark}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-center border-r-0">
                      <div className="flex items-center justify-center gap-0.5">
                        {b.status === "Pending" && (
                          <>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-6 w-6 text-emerald-700 dark:text-emerald-300"
                              onClick={() =>
                                setStatus.mutate({ booking: b, status: "Approved" })
                              }
                              title="Approve"
                            >
                              <Check className="h-3 w-3" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-6 w-6 text-muted-foreground hover:text-destructive"
                              onClick={() =>
                                setStatus.mutate({ booking: b, status: "Rejected" })
                              }
                              title="Reject"
                            >
                              <Ban className="h-3 w-3" />
                            </Button>
                          </>
                        )}
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-6 w-6"
                          onClick={() => openEditBooking(b)}
                          title="Edit booking"
                        >
                          <Pencil className="h-3 w-3" />
                        </Button>
                        {canDelete && (
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6 text-muted-foreground hover:text-destructive"
                            onClick={() => setPendingDelete(b)}
                            title="Delete booking"
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="px-3 py-1.5 text-[10px] text-muted-foreground border-t">
          Showing {rows.length} of {allBookings.length} booking(s)
        </div>
      </div>

      {/* Booking form ----------------------------------------------------- */}
      <Dialog open={bookingOpen} onOpenChange={setBookingOpen}>
        <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingBooking ? "Edit booking" : "New booking"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Resource</Label>
              <Select
                value={form.resourceId}
                onValueChange={(v) => setForm((f) => ({ ...f, resourceId: v }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Pick a facility, vehicle or piece of equipment" />
                </SelectTrigger>
                <SelectContent>
                  {RESOURCE_TYPES.map((type) => {
                    const group = allResources.filter(
                      (r) =>
                        r.resourceType === type &&
                        // A retired resource stays selectable only on the
                        // booking that already points at it, so editing an old
                        // record doesn't silently clear its resource.
                        (r.active || String(r.id) === form.resourceId),
                    );
                    if (!group.length) return null;
                    return group.map((r) => (
                      <SelectItem key={r.id} value={String(r.id)}>
                        {RESOURCE_TYPE_LABELS[type]} — {r.name}
                        {r.identifier ? ` (${r.identifier})` : ""}
                        {r.active ? "" : " · retired"}
                      </SelectItem>
                    ));
                  })}
                </SelectContent>
              </Select>
              {selectedResource && (
                <p className="text-xs text-muted-foreground">
                  {[
                    selectedResource.location,
                    selectedResource.capacity
                      ? `capacity ${selectedResource.capacity}`
                      : null,
                    selectedResource.description,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "No further details recorded."}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="purpose">Purpose</Label>
              <Input
                id="purpose"
                value={form.purpose}
                onChange={(e) =>
                  setForm((f) => ({ ...f, purpose: e.target.value }))
                }
                placeholder="e.g. Client progress meeting"
              />
            </div>

            <div className="grid grid-cols-4 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="startDate">From date</Label>
                <Input
                  id="startDate"
                  type="date"
                  value={form.startDate}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      startDate: e.target.value,
                      // Same-day is the normal case; keeping the end date
                      // behind the start would only ever be a mistake.
                      endDate:
                        f.endDate < e.target.value ? e.target.value : f.endDate,
                    }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="startTime">From time</Label>
                <Input
                  id="startTime"
                  type="time"
                  value={form.startTime}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, startTime: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="endDate">To date</Label>
                <Input
                  id="endDate"
                  type="date"
                  value={form.endDate}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, endDate: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="endTime">To time</Label>
                <Input
                  id="endTime"
                  type="time"
                  value={form.endTime}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, endTime: e.target.value }))
                  }
                />
              </div>
            </div>

            {invalidRange && (
              <p className="text-xs text-destructive">
                A booking must end after it starts.
              </p>
            )}
            {clash && (
              <div className="rounded-md border border-amber-300 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-500/10 px-3 py-2 text-xs flex items-start gap-2">
                <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-300" />
                <span>
                  This clashes with an existing {clash.status.toLowerCase()}{" "}
                  booking: {clash.startDate} {clash.startTime} – {clash.endDate}{" "}
                  {clash.endTime}
                  {clash.requestedBy ? ` (${clash.requestedBy})` : ""}. Saving
                  will be refused until one of them moves.
                </span>
              </div>
            )}

            {/* Only meaningful for a vehicle, so only shown for one. */}
            {selectedResource?.resourceType === "transport" && (
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="pickup">Pick-up</Label>
                  <Input
                    id="pickup"
                    value={form.pickupLocation}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, pickupLocation: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dropoff">Drop-off</Label>
                  <Input
                    id="dropoff"
                    value={form.dropoffLocation}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, dropoffLocation: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pax">Passengers</Label>
                  <Input
                    id="pax"
                    type="number"
                    min={1}
                    value={form.passengers}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, passengers: e.target.value }))
                    }
                  />
                  {selectedResource.capacity != null &&
                    Number(form.passengers) > selectedResource.capacity && (
                      <p className="text-xs text-destructive">
                        Over capacity ({selectedResource.capacity}).
                      </p>
                    )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="dept">Department</Label>
                <Input
                  id="dept"
                  value={form.department}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, department: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Status</Label>
                <Select
                  value={form.status}
                  onValueChange={(v) =>
                    setForm((f) => ({ ...f, status: v as BookingStatus }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {BOOKING_STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bk-remark">Remark</Label>
              <Textarea
                id="bk-remark"
                rows={2}
                value={form.remark}
                onChange={(e) =>
                  setForm((f) => ({ ...f, remark: e.target.value }))
                }
              />
            </div>

            {/* An e-form template marked "use as booking form" can ride along,
                carrying the extra questions a department asks. */}
            {!editingBooking && bookingForms.length > 0 && (
              <div className="border-t pt-4 space-y-3">
                <div className="space-y-1.5">
                  <Label>Attach a booking request form</Label>
                  <Select
                    value={attachTemplateId || "none"}
                    onValueChange={(v) => {
                      setAttachTemplateId(v === "none" ? "" : v);
                      setAttachValues({});
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      {bookingForms.map((t) => (
                        <SelectItem key={t.id} value={String(t.id)}>
                          {t.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {attachTemplate && (
                  <div className="rounded-md border border-border p-3 space-y-4">
                    {(attachTemplate.fields ?? []).map((f: FormFieldDef) => (
                      <div key={f.key} className="space-y-1.5">
                        <Label htmlFor={`att-${f.key}`}>
                          {f.label}
                          {f.required && (
                            <span className="text-destructive"> *</span>
                          )}
                        </Label>
                        {f.type === "textarea" ? (
                          <Textarea
                            id={`att-${f.key}`}
                            rows={2}
                            placeholder={f.placeholder}
                            value={(attachValues[f.key] as string) ?? ""}
                            onChange={(e) =>
                              setAttachValues((cur) => ({
                                ...cur,
                                [f.key]: e.target.value,
                              }))
                            }
                          />
                        ) : f.type === "select" ? (
                          <Select
                            value={(attachValues[f.key] as string) ?? ""}
                            onValueChange={(v) =>
                              setAttachValues((cur) => ({ ...cur, [f.key]: v }))
                            }
                          >
                            <SelectTrigger>
                              <SelectValue
                                placeholder={f.placeholder || "Select…"}
                              />
                            </SelectTrigger>
                            <SelectContent>
                              {(f.options ?? []).map((o) => (
                                <SelectItem key={o} value={o}>
                                  {o}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : f.type === "checkbox" ? (
                          <div className="flex items-center gap-2">
                            <Checkbox
                              id={`att-${f.key}`}
                              checked={attachValues[f.key] === true}
                              onCheckedChange={(v) =>
                                setAttachValues((cur) => ({
                                  ...cur,
                                  [f.key]: v === true,
                                }))
                              }
                            />
                            <Label
                              htmlFor={`att-${f.key}`}
                              className="text-sm font-normal"
                            >
                              {f.placeholder || "Yes"}
                            </Label>
                          </div>
                        ) : (
                          <Input
                            id={`att-${f.key}`}
                            type={
                              f.type === "number"
                                ? "number"
                                : f.type === "date"
                                  ? "date"
                                  : f.type === "time"
                                    ? "time"
                                    : f.type === "email"
                                      ? "email"
                                      : f.type === "phone"
                                        ? "tel"
                                        : "text"
                            }
                            placeholder={f.placeholder}
                            value={(attachValues[f.key] as string) ?? ""}
                            onChange={(e) =>
                              setAttachValues((cur) => ({
                                ...cur,
                                [f.key]: e.target.value,
                              }))
                            }
                          />
                        )}
                        {f.helpText && (
                          <p className="text-xs text-muted-foreground">
                            {f.helpText}
                          </p>
                        )}
                      </div>
                    ))}
                    {attachMissing.length > 0 && (
                      <p className="text-xs text-destructive">
                        Still required:{" "}
                        {attachMissing.map((f) => f.label).join(", ")}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBookingOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!canSaveBooking}
              onClick={() => saveBooking.mutate()}
            >
              {editingBooking ? "Save changes" : "Create booking"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Resources -------------------------------------------------------- */}
      <Dialog open={resourcesOpen} onOpenChange={setResourcesOpen}>
        <DialogContent className="max-w-3xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Bookable resources</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="rounded-md border border-border p-3 space-y-3">
              <h3 className="text-sm font-semibold">
                {editingResource ? `Edit ${editingResource.name}` : "Add a resource"}
              </h3>
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5 col-span-2">
                  <Label htmlFor="res-name">Name</Label>
                  <Input
                    id="res-name"
                    value={resourceForm.name}
                    onChange={(e) =>
                      setResourceForm((f) => ({ ...f, name: e.target.value }))
                    }
                    placeholder="e.g. Meeting Room A / Hilux 4x4"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Type</Label>
                  <Select
                    value={resourceForm.resourceType}
                    onValueChange={(v) =>
                      setResourceForm((f) => ({
                        ...f,
                        resourceType: v as ResourceType,
                      }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {RESOURCE_TYPES.map((t) => (
                        <SelectItem key={t} value={t}>
                          {RESOURCE_TYPE_LABELS[t]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="res-id">
                    {resourceForm.resourceType === "transport"
                      ? "Plate number"
                      : "Code"}
                  </Label>
                  <Input
                    id="res-id"
                    value={resourceForm.identifier}
                    onChange={(e) =>
                      setResourceForm((f) => ({
                        ...f,
                        identifier: e.target.value,
                      }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="res-loc">Location</Label>
                  <Input
                    id="res-loc"
                    value={resourceForm.location}
                    onChange={(e) =>
                      setResourceForm((f) => ({ ...f, location: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="res-cap">Capacity</Label>
                  <Input
                    id="res-cap"
                    type="number"
                    min={1}
                    value={resourceForm.capacity}
                    onChange={(e) =>
                      setResourceForm((f) => ({ ...f, capacity: e.target.value }))
                    }
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="res-desc">Description</Label>
                <Input
                  id="res-desc"
                  value={resourceForm.description}
                  onChange={(e) =>
                    setResourceForm((f) => ({
                      ...f,
                      description: e.target.value,
                    }))
                  }
                />
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="res-active"
                    checked={resourceForm.active}
                    onCheckedChange={(v) =>
                      setResourceForm((f) => ({ ...f, active: v === true }))
                    }
                  />
                  <Label htmlFor="res-active" className="text-sm font-normal">
                    Active — available to book
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  {editingResource && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditingResource(null);
                        setResourceForm(emptyResourceForm());
                      }}
                    >
                      Cancel
                    </Button>
                  )}
                  <Button
                    size="sm"
                    disabled={!resourceForm.name.trim() || saveResource.isPending}
                    onClick={() => saveResource.mutate()}
                  >
                    {editingResource ? "Save" : "Add"}
                  </Button>
                </div>
              </div>
            </div>

            <div className="border rounded-md overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-muted">
                  <tr>
                    <th className="text-left px-2 py-1.5 font-semibold">Name</th>
                    <th className="text-left px-2 py-1.5 font-semibold">Type</th>
                    <th className="text-left px-2 py-1.5 font-semibold">Code</th>
                    <th className="text-left px-2 py-1.5 font-semibold">
                      Location
                    </th>
                    <th className="text-center px-2 py-1.5 font-semibold">Cap.</th>
                    <th className="text-center px-2 py-1.5 font-semibold">
                      Active
                    </th>
                    <th className="text-right px-2 py-1.5 font-semibold">—</th>
                  </tr>
                </thead>
                <tbody>
                  {allResources.length === 0 && (
                    <tr>
                      <td
                        colSpan={7}
                        className="text-center text-muted-foreground py-6"
                      >
                        No resources yet.
                      </td>
                    </tr>
                  )}
                  {allResources.map((r) => (
                    <tr
                      key={r.id}
                      className={`border-t border-border/60 ${r.active ? "" : "bg-muted/40 text-muted-foreground"}`}
                    >
                      <td className="px-2 py-1.5 font-medium">{r.name}</td>
                      <td className="px-2 py-1.5">
                        <Pill className={TYPE_STYLES[r.resourceType]}>
                          {RESOURCE_TYPE_LABELS[r.resourceType]}
                        </Pill>
                      </td>
                      <td className="px-2 py-1.5">{r.identifier || "—"}</td>
                      <td className="px-2 py-1.5">{r.location || "—"}</td>
                      <td className="px-2 py-1.5 text-center tabular-nums">
                        {r.capacity ?? "—"}
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        {r.active ? "Yes" : "No"}
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-6 w-6"
                          onClick={() => {
                            setEditingResource(r);
                            setResourceForm({
                              name: r.name,
                              resourceType: r.resourceType,
                              identifier: r.identifier ?? "",
                              location: r.location ?? "",
                              capacity: r.capacity == null ? "" : String(r.capacity),
                              description: r.description ?? "",
                              active: r.active,
                            });
                          }}
                          title="Edit"
                        >
                          <Pencil className="h-3 w-3" />
                        </Button>
                        {canDelete && (
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6 text-muted-foreground hover:text-destructive"
                            onClick={() => removeResource.mutate(r)}
                            title="Delete (only possible with no bookings against it)"
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!pendingDelete}
        onOpenChange={(o) => !o && setPendingDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this booking?</AlertDialogTitle>
            <AlertDialogDescription>
              Cancelling it instead releases the slot but keeps the record of
              who asked for it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => pendingDelete && removeBooking.mutate(pendingDelete)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
