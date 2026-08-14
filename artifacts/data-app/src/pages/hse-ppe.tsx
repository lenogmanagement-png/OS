import { useState } from "react";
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
} from "@/lib/chart-palette";
import {
  listPpeStock,
  listPpeItems,
  listPpeIssuance,
  createPpeReceipt,
  listHseLocations,
} from "@/lib/hse-ms-api";

const NUM = (n: number | string | null) =>
  n == null ? "—" : Math.round(Number(n)).toLocaleString("en-MY");

export default function HsePpePage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const accents = useAccents();
  const palette = useChartPalette();
  const [locationId, setLocationId] = useState("all");
  const [receiptOpen, setReceiptOpen] = useState(false);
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
        <Button size="sm" className="ml-auto gap-1.5" onClick={() => setReceiptOpen(true)}>
          <Plus className="w-3.5 h-3.5" /> Record Receipt
        </Button>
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
                    <Legend iconSize={8} wrapperStyle={{ fontSize: 10 }} />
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
                cols={["Item", "Unit", "Received", "Issued", "On hand", "Minimum", "Reorder at", "Status"]}
                empty="No PPE items registered yet."
                rows={stock.map((s) => [
                  s.name,
                  s.unit,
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
          <ReportCard
            title={`Holdings (${issuance.length})`}
            bodyClassName="overflow-auto max-h-[600px] -mx-4 px-4"
          >
            <DataTable
              cols={["Holder", "Role", "Item", "Brand", "Size", "Issued", "Months held", "Qty", "Condition"]}
              empty="No PPE has been issued yet."
              rows={issuance.map((r) => [
                r.holderName,
                r.role ?? "—",
                r.itemName ?? "—",
                r.brand ?? "—",
                r.size ?? "—",
                r.issuedDate ?? "—",
                r.monthsHeld ?? "—",
                r.quantity,
                r.condition ?? "—",
              ])}
            />
          </ReportCard>
          <p className="text-[10px] text-muted-foreground mt-3">
            Months held is derived from the issue date on every read, so it
            cannot go stale the way a written-in figure would.
          </p>
        </TabsContent>
      </Tabs>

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
