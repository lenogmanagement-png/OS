import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Package,
  Plus,
  AlertTriangle,
  AlertCircle,
  Boxes,
  Users,
  Wallet,
  ClipboardList,
  PackagePlus,
  UserPlus,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RTooltip,
  Legend,
  ResponsiveContainer,
  Cell,
} from "recharts";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { SearchableSelect } from "@/components/searchable-select";
import { useToast } from "@/hooks/use-toast";
import {
  SectionHeader,
  ReportCard,
  ChartCard,
  DataTable,
  KpiRow,
  KpiTile,
  FilterBar,
  FilterSelect,
  ReportTabsList,
  ReportTab,
  StatusBadge,
} from "@/components/report-ui";
import {
  useAccents,
  useChartPalette,
  tooltipStyle,
  gridStyle,
  axisTick,
  legendCaps,
} from "@/lib/chart-palette";
import {
  listPpeStock,
  listPpeItems,
  listPpeIssuance,
  createPpeItem,
  createPpeReceipt,
  createPpeIssuance,
  updatePpeIssuance,
  listHseLocations,
  type PpeItem,
  type PpeIssuanceRow,
} from "@/lib/hse-ms-api";
import { useHseContractOptions, useHseContractLabels } from "@/lib/hse-contract-options";
import { PPE_PRESETS, ppeItemName } from "@/lib/ppe-catalogue";

/** Kept in step with PPE_UNITS and PPE_CONDITIONS in the schema. */
const UNITS = [
  { value: "pcs", label: "Pcs" },
  { value: "pair", label: "Pair" },
  { value: "box", label: "Box" },
];
const CONDITIONS = ["Good", "Fair", "Poor"];
const MANUAL = "__manual__";
const NONE = "__none__";

const NUM = (n: number | string | null) =>
  n == null ? "—" : Math.round(Number(n)).toLocaleString("en-MY");


/**
 * Registering a catalogue item.
 *
 * Guided rather than free text: pick the category, then the colour or type,
 * then the size, and the name is composed for you. That is the whole point —
 * one helmet typed three ways is three items, each with a third of the stock,
 * and no reorder alert that means anything. "Other" is still there for
 * whatever the standing list does not cover.
 */
function AddItemDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const EMPTY = {
    category: "",
    variant: "",
    size: "",
    manualName: "",
    unit: "pcs",
    unitCost: "",
    minStock: "",
    reorderLevel: "",
  };
  const [form, setForm] = useState(EMPTY);

  const preset = PPE_PRESETS.find((p) => p.category === form.category);
  const isManual = form.category === MANUAL;
  const name = isManual
    ? form.manualName.trim()
    : form.category
      ? ppeItemName({ category: form.category, variant: form.variant, size: form.size })
      : "";

  const create = useMutation({
    mutationFn: () =>
      createPpeItem({
        name,
        category: isManual ? null : form.category,
        variant: isManual ? null : form.variant || null,
        size: isManual ? null : form.size || null,
        unit: form.unit,
        unitCost: form.unitCost.trim() || null,
        minStock: Number(form.minStock) || 0,
        reorderLevel: Number(form.reorderLevel) || 0,
      } as Partial<PpeItem>),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hse-ppe-items"] });
      qc.invalidateQueries({ queryKey: ["hse-ppe-stock"] });
      setForm(EMPTY);
      onOpenChange(false);
      toast({ title: "PPE item registered" });
    },
    onError: (err: unknown) =>
      toast({
        title: "Could not register the item",
        description: String(err instanceof Error ? err.message : err),
        variant: "destructive",
      }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Register PPE Item</DialogTitle>
          <DialogDescription>
            Adds an item to the catalogue. Stock is added separately, through
            Record Receipt.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">Item</Label>
            <Select
              value={form.category}
              onValueChange={(v) =>
                // Variant and size belong to the category — carrying them
                // across would compose a name like "Respirator — Dark Green".
                setForm({ ...form, category: v, variant: "", size: "" })
              }
            >
              <SelectTrigger className="h-9"><SelectValue placeholder="Select an item…" /></SelectTrigger>
              <SelectContent>
                {PPE_PRESETS.map((p) => (
                  <SelectItem key={p.category} value={p.category}>{p.category}</SelectItem>
                ))}
                <SelectItem value={MANUAL}>Other — enter manually</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {isManual && (
            <div className="space-y-1">
              <Label className="text-xs">Item name</Label>
              <Input
                className="h-9"
                placeholder="e.g. Face Shield"
                value={form.manualName}
                onChange={(e) => setForm({ ...form, manualName: e.target.value })}
              />
            </div>
          )}

          {preset && preset.variants.length > 0 && (
            <div className="space-y-1">
              <Label className="text-xs">
                {preset.category === "Safety Helmet" || preset.category === "Coverall"
                  ? "Colour"
                  : "Type"}
              </Label>
              <Select
                value={form.variant}
                onValueChange={(v) => setForm({ ...form, variant: v })}
              >
                <SelectTrigger className="h-9"><SelectValue placeholder="Select…" /></SelectTrigger>
                <SelectContent>
                  {preset.variants.map((v) => (
                    <SelectItem key={v} value={v}>{v}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {preset && preset.sizes.length > 0 && (
            <div className="space-y-1">
              <Label className="text-xs">Size</Label>
              <Select
                value={form.size || NONE}
                onValueChange={(v) => setForm({ ...form, size: v === NONE ? "" : v })}
              >
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>No size</SelectItem>
                  {preset.sizes.map((z) => (
                    <SelectItem key={z} value={z}>{z}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">Unit</Label>
              <Select value={form.unit} onValueChange={(v) => setForm({ ...form, unit: v })}>
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {UNITS.map((u) => (
                    <SelectItem key={u.value} value={u.value}>{u.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Price per unit (RM)</Label>
              <Input
                className="h-9"
                type="number"
                step="0.01"
                min="0"
                value={form.unitCost}
                onChange={(e) => setForm({ ...form, unitCost: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Minimum stock</Label>
              <Input
                className="h-9"
                type="number"
                min="0"
                value={form.minStock}
                onChange={(e) => setForm({ ...form, minStock: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Reorder at</Label>
              <Input
                className="h-9"
                type="number"
                min="0"
                value={form.reorderLevel}
                onChange={(e) => setForm({ ...form, reorderLevel: e.target.value })}
              />
            </div>
          </div>

          {name && (
            <p className="text-[11px] text-muted-foreground">
              Registers as <strong>{name}</strong>, counted in{" "}
              {UNITS.find((u) => u.value === form.unit)?.label.toLowerCase()}.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!name || create.isPending} onClick={() => create.mutate()}>
            Register
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Issuing PPE to a person.
 *
 * The register has to identify the holder months later, so it takes the NRIC
 * and phone number alongside the name — most holders are site crew with no
 * account and no employee record to look any of it up from. The contract
 * comes from the same list Manpower Entry Monitoring uses, so a person's PPE
 * and their plant entry are filed against the same contract.
 */
function IssueDialog({
  open,
  onOpenChange,
  items,
  locationId,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  items: PpeItem[];
  locationId: number | null;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const contractOptions = useHseContractOptions();
  const EMPTY = {
    holderName: "",
    nric: "",
    phone: "",
    contractAttachedTo: "",
    itemId: "",
    quantity: "1",
    issuedDate: new Date().toISOString().slice(0, 10),
    issuedBy: "",
    size: "",
    brand: "",
    condition: "Good",
    remark: "",
  };
  const [form, setForm] = useState(EMPTY);

  const create = useMutation({
    mutationFn: () =>
      createPpeIssuance({
        itemId: Number(form.itemId),
        locationId,
        holderName: form.holderName.trim(),
        nric: form.nric.trim() || null,
        phone: form.phone.trim() || null,
        contractAttachedTo: form.contractAttachedTo || null,
        issuedBy: form.issuedBy.trim() || null,
        quantity: Number(form.quantity) || 1,
        issuedDate: form.issuedDate || null,
        size: form.size.trim() || null,
        brand: form.brand.trim() || null,
        condition: form.condition || null,
        remark: form.remark.trim() || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hse-ppe-issuance"] });
      qc.invalidateQueries({ queryKey: ["hse-ppe-stock"] });
      setForm(EMPTY);
      onOpenChange(false);
      toast({ title: "PPE issued" });
    },
    onError: (err: unknown) =>
      toast({
        title: "Could not record the issuance",
        description: String(err instanceof Error ? err.message : err),
        variant: "destructive",
      }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Issue PPE</DialogTitle>
          <DialogDescription>
            Records who took what. Issuing reduces on-hand stock, which is
            received minus issued.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="text-xs">Name</Label>
            <Input
              className="h-9"
              value={form.holderName}
              onChange={(e) => setForm({ ...form, holderName: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">NRIC</Label>
            <Input
              className="h-9"
              placeholder="e.g. 900101-01-5555"
              value={form.nric}
              onChange={(e) => setForm({ ...form, nric: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Phone number</Label>
            <Input
              className="h-9"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Date</Label>
            <Input
              className="h-9"
              type="date"
              value={form.issuedDate}
              onChange={(e) => setForm({ ...form, issuedDate: e.target.value })}
            />
          </div>
          <div className="space-y-1 col-span-2">
            <Label className="text-xs">Contract</Label>
            <SearchableSelect
              value={form.contractAttachedTo}
              onChange={(v) => setForm({ ...form, contractAttachedTo: v })}
              options={contractOptions.map(({ value, label }) => ({ value, label }))}
              placeholder="Select a contract…"
              searchPlaceholder="Search by CTR number, reference or description…"
              emptyText="No matching contract."
            />
          </div>
          <div className="space-y-1 col-span-2">
            <Label className="text-xs">Item taken</Label>
            <SearchableSelect
              value={form.itemId}
              onChange={(v) => setForm({ ...form, itemId: v })}
              options={items.map((i) => ({ value: String(i.id), label: i.name }))}
              placeholder="Select an item…"
              searchPlaceholder="Search the catalogue…"
              emptyText="No matching item. Register it first."
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Quantity</Label>
            <Input
              className="h-9"
              type="number"
              min={1}
              value={form.quantity}
              onChange={(e) => setForm({ ...form, quantity: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Issued by</Label>
            <Input
              className="h-9"
              placeholder="e.g. Syahmi"
              value={form.issuedBy}
              onChange={(e) => setForm({ ...form, issuedBy: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Size</Label>
            <Input
              className="h-9"
              value={form.size}
              onChange={(e) => setForm({ ...form, size: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Brand</Label>
            <Input
              className="h-9"
              value={form.brand}
              onChange={(e) => setForm({ ...form, brand: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Condition</Label>
            <Select value={form.condition} onValueChange={(v) => setForm({ ...form, condition: v })}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                {CONDITIONS.map((c) => (
                  <SelectItem key={c} value={c}>{c}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1 col-span-2">
            <Label className="text-xs">Remark</Label>
            <Textarea
              rows={2}
              value={form.remark}
              onChange={(e) => setForm({ ...form, remark: e.target.value })}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            disabled={!form.holderName.trim() || !form.itemId || create.isPending}
            onClick={() => create.mutate()}
          >
            Issue
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Recording a return.
 *
 * The holding stays on the register — it is the record that the person had
 * the item, and for how long. What the return adds is when it came back and
 * in what state, which is what decides whether it gets reissued or replaced.
 */
function ReturnDialog({
  row,
  onOpenChange,
}: {
  row: PpeIssuanceRow | null;
  onOpenChange: (v: boolean) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [form, setForm] = useState({
    returnedDate: new Date().toISOString().slice(0, 10),
    returnCondition: "Good",
    returnRemark: "",
  });

  const save = useMutation({
    mutationFn: () =>
      updatePpeIssuance(row!.id, {
        returned: true,
        returnedDate: form.returnedDate || null,
        returnCondition: form.returnCondition || null,
        returnRemark: form.returnRemark.trim() || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hse-ppe-issuance"] });
      onOpenChange(false);
      toast({ title: "Return recorded" });
    },
    onError: (err: unknown) =>
      toast({
        title: "Could not record the return",
        description: String(err instanceof Error ? err.message : err),
        variant: "destructive",
      }),
  });

  return (
    <Dialog open={row !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Record Return</DialogTitle>
          <DialogDescription>
            {row && (
              <>
                {row.itemName} held by {row.holderName}. The holding stays on
                the register; returned PPE is not added back to stock.
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">Return date</Label>
            <Input
              className="h-9"
              type="date"
              value={form.returnedDate}
              onChange={(e) => setForm({ ...form, returnedDate: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Condition on return</Label>
            <Select
              value={form.returnCondition}
              onValueChange={(v) => setForm({ ...form, returnCondition: v })}
            >
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                {CONDITIONS.map((c) => (
                  <SelectItem key={c} value={c}>{c}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Remark</Label>
            <Textarea
              rows={2}
              placeholder="e.g. Torn at the knee, not reissuable"
              value={form.returnRemark}
              onChange={(e) => setForm({ ...form, returnRemark: e.target.value })}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={save.isPending} onClick={() => save.mutate()}>
            Record return
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function HsePpePage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const accents = useAccents();
  const palette = useChartPalette();
  const [locationId, setLocationId] = useState("all");
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [addItemOpen, setAddItemOpen] = useState(false);
  const [issueOpen, setIssueOpen] = useState(false);
  const [returning, setReturning] = useState<PpeIssuanceRow | null>(null);
  const [showReturned, setShowReturned] = useState(false);
  const [receipt, setReceipt] = useState({
    itemId: "",
    quantity: "",
    receivedDate: "",
    supplier: "",
  });

  const locFilter = locationId === "all" ? undefined : Number(locationId);

  const { data: locations = [] } = useQuery({
    queryKey: ["hse-locations"],
    queryFn: listHseLocations,
  });
  const { data: stock = [], isLoading } = useQuery({
    queryKey: ["hse-ppe-stock", locationId],
    queryFn: () => listPpeStock(locFilter),
  });
  const { data: items = [] } = useQuery({
    queryKey: ["hse-ppe-items"],
    queryFn: listPpeItems,
  });
  const { data: issuance = [] } = useQuery({
    queryKey: ["hse-ppe-issuance", locationId],
    queryFn: () => listPpeIssuance(locFilter),
  });

  const addReceipt = useMutation({
    mutationFn: () =>
      createPpeReceipt({
        itemId: Number(receipt.itemId),
        locationId: locFilter ?? null,
        quantity: Number(receipt.quantity),
        receivedDate: receipt.receivedDate || null,
        supplier: receipt.supplier || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hse-ppe-stock"] });
      setReceiptOpen(false);
      setReceipt({ itemId: "", quantity: "", receivedDate: "", supplier: "" });
      toast({ title: "Stock receipt recorded" });
    },
    onError: (err: unknown) =>
      toast({
        title: "Could not record receipt",
        description: String(err instanceof Error ? err.message : err),
        variant: "destructive",
      }),
  });

  const contractLabels = useHseContractLabels();

  // Returned holdings stay on the register — they are the record that the
  // person had the item — but the list is read to answer "who is holding
  // what", so they are out of the way until asked for.
  const visibleIssuance = useMemo(
    () => (showReturned ? issuance : issuance.filter((r) => !r.returned)),
    [issuance, showReturned],
  );

  const statusBadge = (s: string) => (
    <StatusBadge
      status={s === "critical" ? "Critical" : s === "reorder" ? "Reorder" : "OK"}
    />
  );

  return (
    <div className="p-6 space-y-5 max-w-[1700px] mx-auto">
      <div className="flex items-center gap-2.5 flex-wrap">
        <Package className="w-5 h-5 text-primary" />
        <h1 className="font-display text-[22px] font-bold uppercase tracking-[0.16em] leading-none">
          PPE Management
        </h1>
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setAddItemOpen(true)}>
            <PackagePlus className="w-3.5 h-3.5" /> Register Item
          </Button>
          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setIssueOpen(true)}>
            <UserPlus className="w-3.5 h-3.5" /> Issue PPE
          </Button>
          <Button size="sm" className="gap-1.5" onClick={() => setReceiptOpen(true)}>
            <Plus className="w-3.5 h-3.5" /> Record Receipt
          </Button>
        </div>
      </div>

      <FilterBar active={locationId !== "all"} onReset={() => setLocationId("all")}>
        <FilterSelect
          label="Location"
          value={locationId}
          onChange={setLocationId}
          allLabel="All Locations"
          options={locations.map((l) => ({ value: String(l.id), label: l.name }))}
        />
      </FilterBar>

      <KpiRow>
        <KpiTile
          label="Item Types"
          value={stock.length}
          sub="Tracked in the catalogue"
          accent="teal"
          icon={<Package className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Critical"
          value={stock.filter((s) => s.status === "critical").length}
          sub="At or below minimum"
          accent="red"
          icon={<AlertTriangle className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Reorder"
          value={stock.filter((s) => s.status === "reorder").length}
          sub="At reorder level"
          accent="amber"
          icon={<AlertCircle className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Total On Hand"
          value={NUM(stock.reduce((s, r) => s + r.on_hand, 0))}
          sub="Received minus issued"
          accent="blue"
          icon={<Boxes className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Holdings Issued"
          value={NUM(issuance.length)}
          sub="Issuance records"
          accent="purple"
          icon={<Users className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Stock Value"
          value={`RM ${NUM(
            stock.reduce((s, r) => s + r.on_hand * Number(r.unit_cost ?? 0), 0),
          )}`}
          sub="On hand × unit cost"
          accent="green"
          icon={<Wallet className="w-3.5 h-3.5" />}
        />
      </KpiRow>

      <Tabs defaultValue="stock">
        <ReportTabsList>
          <ReportTab value="stock" icon={<Package className="w-3.5 h-3.5" />}>
            Stock
          </ReportTab>
          <ReportTab value="issuance" icon={<ClipboardList className="w-3.5 h-3.5" />}>
            Issuance Register
          </ReportTab>
        </ReportTabsList>

        <TabsContent value="stock" className="mt-5">
          <SectionHeader>Stock on Hand</SectionHeader>

          <div className="mb-3.5">
            <ChartCard
              title="Stock Level Overview — Current vs Thresholds"
              height={255}
              table={
                <DataTable
                  cols={["Item", "On hand", "Minimum", "Reorder at"]}
                  rows={stock.map((s) => [
                    s.name, NUM(s.on_hand), NUM(s.min_stock), NUM(s.reorder_level),
                  ])}
                />
              }
            >
              {stock.length === 0 ? (
                <div className="h-full grid place-items-center px-6">
                  <p className="text-xs text-muted-foreground text-center">
                    No PPE items registered yet.
                  </p>
                </div>
              ) : (
                <ResponsiveContainer>
                  <ComposedChart data={stock} margin={{ top: 14, right: 8, left: -14, bottom: 4 }}>
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="name" tick={{ ...axisTick, fontSize: 9 }} interval={0} angle={-20} textAnchor="end" height={62} />
                    <YAxis tick={axisTick} allowDecimals={false} />
                    <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                    <Legend formatter={legendCaps} iconSize={8} wrapperStyle={{ fontSize: 10 }} />
                    <Bar dataKey="on_hand" name="On hand" radius={[4, 4, 0, 0]} maxBarSize={30}>
                      {stock.map((s, i) => (
                        <Cell
                          key={i}
                          fill={
                            s.status === "critical"
                              ? accents.red
                              : s.status === "reorder"
                                ? accents.amber
                                : palette[0]
                          }
                        />
                      ))}
                    </Bar>
                    <Line type="monotone" dataKey="reorder_level" name="Reorder level" stroke={accents.amber} strokeWidth={2} strokeDasharray="4 3" dot={false} />
                    <Line type="monotone" dataKey="min_stock" name="Minimum" stroke={accents.red} strokeWidth={2} dot={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>

          <ReportCard title="Inventory" bodyClassName="overflow-x-auto -mx-4 px-4">
            {isLoading ? (
              <p className="text-xs text-muted-foreground py-6 text-center">Loading…</p>
            ) : (
              <DataTable
                cols={["Item", "Unit", "Price", "Received", "Issued", "On hand", "Minimum", "Reorder at", "Status"]}
                empty="No PPE items registered yet."
                rows={stock.map((s) => [
                  s.name,
                  UNITS.find((u) => u.value === s.unit)?.label ?? s.unit,
                  s.unit_cost == null ? "—" : `RM ${Number(s.unit_cost).toFixed(2)}`,
                  NUM(s.received),
                  NUM(s.issued),
                  NUM(s.on_hand),
                  NUM(s.min_stock),
                  NUM(s.reorder_level),
                  statusBadge(s.status),
                ])}
              />
            )}
          </ReportCard>
          <p className="text-[10px] text-muted-foreground mt-3">
            On hand is received minus issued, computed on every read. Nothing
            stores a running total, so the number here can always be traced to
            the movements behind it.
          </p>
        </TabsContent>

        <TabsContent value="issuance" className="mt-5">
          <SectionHeader>Issuance Register</SectionHeader>
          <label className="flex items-center gap-2 text-xs mb-3 cursor-pointer w-fit">
            <Checkbox
              checked={showReturned}
              onCheckedChange={(v) => setShowReturned(v === true)}
            />
            Show returned holdings
          </label>
          <ReportCard
            title={`Holdings (${visibleIssuance.length})`}
            bodyClassName="overflow-auto max-h-[600px] -mx-4 px-4"
          >
            <DataTable
              cols={[
                "Name", "NRIC", "Phone", "Contract", "Item taken", "Qty",
                "Issued", "Months held", "Issued by", "Condition", "Returned", "",
              ]}
              empty="No PPE has been issued yet."
              rows={visibleIssuance.map((r) => [
                r.holderName,
                r.nric ?? "—",
                r.phone ?? "—",
                contractLabels.label(r.contractAttachedTo) || "—",
                r.itemName ?? "—",
                r.quantity,
                r.issuedDate ?? "—",
                r.monthsHeld ?? "—",
                r.issuedBy ?? "—",
                r.condition ?? "—",
                r.returned ? (
                  <span className="text-xs">
                    {r.returnedDate ?? "Yes"}
                    {r.returnCondition ? ` · ${r.returnCondition}` : ""}
                  </span>
                ) : (
                  <Checkbox
                    checked={false}
                    aria-label="Record return"
                    onCheckedChange={(v) => {
                      // Ticking opens the dialog rather than saving straight
                      // away: a return without its date and condition is the
                      // half of the record worth having.
                      if (v === true) setReturning(r);
                    }}
                  />
                ),
                r.returned ? (
                  "—"
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 gap-1 text-[11px]"
                    onClick={() => setReturning(r)}
                  >
                    <Undo2 className="h-3 w-3" /> Return
                  </Button>
                ),
              ])}
            />
          </ReportCard>
          <p className="text-[10px] text-muted-foreground mt-3">
            Months held is derived from the issue date on every read, so it
            cannot go stale the way a written-in figure would. Returned
            holdings stay on the register, and returned PPE is not added back
            to on-hand stock.
          </p>
        </TabsContent>
      </Tabs>

      <AddItemDialog open={addItemOpen} onOpenChange={setAddItemOpen} />
      <IssueDialog
        open={issueOpen}
        onOpenChange={setIssueOpen}
        items={items}
        locationId={locFilter ?? null}
      />
      <ReturnDialog row={returning} onOpenChange={() => setReturning(null)} />

      <Dialog open={receiptOpen} onOpenChange={setReceiptOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Stock Receipt</DialogTitle>
            <DialogDescription>
              Adds to on-hand stock for
              {locationId === "all"
                ? " no particular location"
                : ` ${locations.find((l) => String(l.id) === locationId)?.name}`}
              .
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs">Item</Label>
              <Select
                value={receipt.itemId}
                onValueChange={(v) => setReceipt({ ...receipt, itemId: v })}
              >
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Select an item…" />
                </SelectTrigger>
                <SelectContent>
                  {items.map((i) => (
                    <SelectItem key={i.id} value={String(i.id)}>
                      {i.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Quantity</Label>
              <Input
                type="number"
                min={1}
                value={receipt.quantity}
                onChange={(e) => setReceipt({ ...receipt, quantity: e.target.value })}
                className="h-9"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Received date</Label>
              <Input
                type="date"
                value={receipt.receivedDate}
                onChange={(e) => setReceipt({ ...receipt, receivedDate: e.target.value })}
                className="h-9"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Supplier</Label>
              <Input
                value={receipt.supplier}
                onChange={(e) => setReceipt({ ...receipt, supplier: e.target.value })}
                className="h-9"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReceiptOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={
                addReceipt.isPending ||
                !receipt.itemId ||
                !(Number(receipt.quantity) > 0)
              }
              onClick={() => addReceipt.mutate()}
            >
              Record
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
