import { useState, useRef } from "react";
import { useParams, useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Plus,
  Trash2,
  Loader2,
  FileText,
  Save,
  CheckCircle2,
  Printer,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { printArea } from "@/lib/print-utils";
import { InitialQuotationDocument } from "@/components/initial-quotation-document";
import {
  getInitialQuotation,
  updateInitialQuotation,
  addLineItem,
  updateLineItem,
  deleteLineItem,
  getSorOptions,
  type InitialQuotationLineItem,
  type SorOption,
} from "@/lib/initial-quotation-api";

const money = (n: number) =>
  n.toLocaleString("en-MY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

function AddSorLineDialog({
  contractId,
  open,
  onOpenChange,
  onAdd,
}: {
  contractId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (line: {
    description: string;
    unitPrice: number;
    uom: string;
    sourceSorId: number;
    sourceRateVariant: string;
    referenceCode: string | null;
  }) => void;
}) {
  const { data: options } = useQuery({
    queryKey: ["initial-quotation-sor-options", contractId],
    queryFn: () => getSorOptions(contractId),
    enabled: open,
  });
  const [positionId, setPositionId] = useState("");
  const [variantIdx, setVariantIdx] = useState("");
  const position = options?.find((o) => String(o.sorId) === positionId);
  const variant = position?.variants[Number(variantIdx)];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Add line from Schedule of Rates</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <div className="space-y-1.5">
            <Label>Position</Label>
            <Select
              value={positionId}
              onValueChange={(v) => {
                setPositionId(v);
                setVariantIdx("");
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select position…" />
              </SelectTrigger>
              <SelectContent>
                {(options ?? []).map((o: SorOption) => (
                  <SelectItem key={o.sorId} value={String(o.sorId)}>
                    {o.position}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {position && (
            <div className="space-y-1.5">
              <Label>Rate</Label>
              <Select value={variantIdx} onValueChange={setVariantIdx}>
                <SelectTrigger>
                  <SelectValue placeholder="Select rate…" />
                </SelectTrigger>
                <SelectContent>
                  {position.variants.map((v, i) => (
                    <SelectItem key={i} value={String(i)}>
                      {v.label} — RM {money(v.rate)} / {v.uom}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button
            disabled={!position || !variant}
            onClick={() => {
              if (!position || !variant) return;
              onAdd({
                description: position.position,
                unitPrice: variant.rate,
                uom: variant.uom,
                sourceSorId: position.sorId,
                sourceRateVariant: variant.label,
                referenceCode: variant.code,
              });
              setPositionId("");
              setVariantIdx("");
              onOpenChange(false);
            }}
          >
            Add Line
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LineRow({
  line,
  onUpdate,
  onDelete,
}: {
  line: InitialQuotationLineItem;
  onUpdate: (patch: Partial<InitialQuotationLineItem>) => void;
  onDelete: () => void;
}) {
  const total = Number(line.qty || 0) * Number(line.unitPrice || 0);
  return (
    <tr className="border-t border-border">
      <td className="p-1 w-20">
        <Input
          defaultValue={line.referenceCode ?? ""}
          onBlur={(e) => {
            if (e.target.value !== (line.referenceCode ?? ""))
              onUpdate({ referenceCode: e.target.value });
          }}
          className="h-8 text-xs border-transparent hover:border-input focus:border-input"
        />
      </td>
      <td className="p-1">
        <Input
          defaultValue={line.description}
          onBlur={(e) => {
            if (e.target.value !== line.description)
              onUpdate({ description: e.target.value });
          }}
          className="h-8 text-xs border-transparent hover:border-input focus:border-input"
        />
      </td>
      <td className="p-1 w-20">
        <Input
          type="number"
          step="0.01"
          defaultValue={line.qty}
          onBlur={(e) => {
            if (e.target.value !== line.qty) onUpdate({ qty: e.target.value });
          }}
          className="h-8 text-xs text-right border-transparent hover:border-input focus:border-input"
        />
      </td>
      <td className="p-1 w-20">
        <Input
          defaultValue={line.uom ?? ""}
          onBlur={(e) => {
            if (e.target.value !== (line.uom ?? ""))
              onUpdate({ uom: e.target.value });
          }}
          className="h-8 text-xs border-transparent hover:border-input focus:border-input"
        />
      </td>
      <td className="p-1 w-28">
        <Input
          type="number"
          step="0.01"
          defaultValue={line.unitPrice}
          onBlur={(e) => {
            if (e.target.value !== line.unitPrice)
              onUpdate({ unitPrice: e.target.value });
          }}
          className="h-8 text-xs text-right border-transparent hover:border-input focus:border-input"
        />
      </td>
      <td className="p-1 w-28 text-right text-xs font-medium pr-3">
        {money(total)}
      </td>
      <td className="p-1 w-8">
        <button
          onClick={onDelete}
          className="text-muted-foreground hover:text-destructive transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </td>
    </tr>
  );
}

export default function InitialQuotationEditor() {
  const params = useParams();
  const id = Number(params.id);
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [sorDialogOpen, setSorDialogOpen] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["initial-quotation", id],
    queryFn: () => getInitialQuotation(id),
    enabled: Number.isInteger(id),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["initial-quotation", id] });

  const headerMutation = useMutation({
    mutationFn: (patch: Record<string, string>) =>
      updateInitialQuotation(id, patch),
    onSuccess: invalidate,
    onError: (err: unknown) =>
      toast({
        title: "Failed to save",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  const finalizeMutation = useMutation({
    mutationFn: () => updateInitialQuotation(id, { status: "final" }),
    onSuccess: () => {
      invalidate();
      toast({ title: "Quotation finalized" });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to finalize",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  const quotationNoRef = useRef<HTMLInputElement>(null);
  const quotationDateRef = useRef<HTMLInputElement>(null);
  const clientNameRef = useRef<HTMLInputElement>(null);
  const clientAddressRef = useRef<HTMLTextAreaElement>(null);
  const attentionToRef = useRef<HTMLInputElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const yourRefRef = useRef<HTMLInputElement>(null);
  const fromRefRef = useRef<HTMLInputElement>(null);
  const srfNoRef = useRef<HTMLInputElement>(null);

  function handleSave() {
    headerMutation.mutate(
      {
        quotationNo: quotationNoRef.current?.value ?? "",
        quotationDate: quotationDateRef.current?.value ?? "",
        clientName: clientNameRef.current?.value ?? "",
        clientAddress: clientAddressRef.current?.value ?? "",
        attentionTo: attentionToRef.current?.value ?? "",
        subject: subjectRef.current?.value ?? "",
        yourRef: yourRefRef.current?.value ?? "",
        fromRef: fromRefRef.current?.value ?? "",
        srfNo: srfNoRef.current?.value ?? "",
      },
      { onSuccess: () => toast({ title: "Saved" }) },
    );
  }

  const addMutation = useMutation({
    mutationFn: (line: Partial<InitialQuotationLineItem>) =>
      addLineItem(id, {
        description: line.description ?? "",
        referenceCode: line.referenceCode ?? null,
        qty: line.qty ?? "1",
        uom: line.uom ?? null,
        unitPrice: String(line.unitPrice ?? 0),
        sourceSorId: line.sourceSorId ?? null,
        sourceRateVariant: line.sourceRateVariant ?? null,
        sortOrder: data?.lineItems.length ?? 0,
      }),
    onSuccess: invalidate,
    onError: (err: unknown) =>
      toast({
        title: "Failed to add line",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  const updateLineMutation = useMutation({
    mutationFn: ({
      lineId,
      patch,
    }: {
      lineId: number;
      patch: Partial<InitialQuotationLineItem>;
    }) => updateLineItem(lineId, patch),
    onSuccess: invalidate,
    onError: (err: unknown) =>
      toast({
        title: "Failed to update line",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  const deleteLineMutation = useMutation({
    mutationFn: deleteLineItem,
    onSuccess: invalidate,
    onError: (err: unknown) =>
      toast({
        title: "Failed to delete line",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  if (isLoading || !data) {
    return (
      <div className="p-8 flex items-center justify-center text-sm text-muted-foreground gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading…
      </div>
    );
  }

  const total = data.lineItems.reduce(
    (sum, l) => sum + Number(l.qty || 0) * Number(l.unitPrice || 0),
    0,
  );

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <button
        onClick={() => setLocation("/initial-quotation")}
        className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Back to Initial Quotation
      </button>

      <div className="flex items-center gap-2 flex-wrap">
        <FileText className="w-5 h-5 text-primary" />
        <h1 className="text-lg font-bold">
          {data.quotationNo || `Draft #${data.id}`}
        </h1>
        <span className="text-xs text-muted-foreground">
          {data.mode === "sor" ? "Follows Contract SoR" : "Free Text"} ·{" "}
          {data.status === "final" ? "Final" : "Draft"}
        </span>
        <div className="flex-1" />
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5"
          onClick={handleSave}
          disabled={headerMutation.isPending}
        >
          {headerMutation.isPending ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Save className="w-3.5 h-3.5" />
          )}
          Save
        </Button>
        {data.status !== "final" && (
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5"
            onClick={() => finalizeMutation.mutate()}
            disabled={finalizeMutation.isPending}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            Finalize
          </Button>
        )}
        <Button
          size="sm"
          className="gap-1.5"
          onClick={() =>
            printArea("initial-quotation", {
              fileName: data.quotationNo || `Quotation-Draft-${data.id}`,
            })
          }
        >
          <Printer className="w-3.5 h-3.5" />
          Print / Save PDF
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label>Quotation No.</Label>
          <Input
            ref={quotationNoRef}
            defaultValue={data.quotationNo ?? ""}
            onBlur={(e) =>
              headerMutation.mutate({ quotationNo: e.target.value })
            }
            className="h-9 text-sm"
          />
        </div>
        <div className="space-y-1.5">
          <Label>Quotation Date</Label>
          <Input
            ref={quotationDateRef}
            type="date"
            defaultValue={data.quotationDate ?? ""}
            onBlur={(e) =>
              headerMutation.mutate({ quotationDate: e.target.value })
            }
            className="h-9 text-sm"
          />
        </div>
        <div className="space-y-1.5">
          <Label>Client Name</Label>
          <Input
            ref={clientNameRef}
            defaultValue={data.clientName ?? ""}
            onBlur={(e) =>
              headerMutation.mutate({ clientName: e.target.value })
            }
            className="h-9 text-sm"
          />
        </div>
        <div className="space-y-1.5">
          <Label>Attention To</Label>
          <Input
            ref={attentionToRef}
            defaultValue={data.attentionTo ?? ""}
            onBlur={(e) =>
              headerMutation.mutate({ attentionTo: e.target.value })
            }
            className="h-9 text-sm"
          />
        </div>
        <div className="col-span-2 space-y-1.5">
          <Label>Client Address</Label>
          <Textarea
            ref={clientAddressRef}
            defaultValue={data.clientAddress ?? ""}
            onBlur={(e) =>
              headerMutation.mutate({ clientAddress: e.target.value })
            }
            placeholder={
              "One line per address line, e.g.\nKawasan Perindustrian Rancha-Rancha,\nP.O. Box 80079,\n87010, Federal Territory Labuan"
            }
            rows={3}
            className="text-sm resize-none"
          />
        </div>
        <div className="space-y-1.5">
          <Label>Your Ref</Label>
          <Input
            ref={yourRefRef}
            defaultValue={data.yourRef ?? ""}
            onBlur={(e) => headerMutation.mutate({ yourRef: e.target.value })}
            className="h-9 text-sm"
          />
        </div>
        <div className="space-y-1.5">
          <Label>From</Label>
          <Input
            ref={fromRefRef}
            defaultValue={data.fromRef ?? ""}
            onBlur={(e) => headerMutation.mutate({ fromRef: e.target.value })}
            className="h-9 text-sm"
          />
        </div>
        <div className="space-y-1.5">
          <Label>SRF No</Label>
          <Input
            ref={srfNoRef}
            defaultValue={data.srfNo ?? ""}
            onBlur={(e) => headerMutation.mutate({ srfNo: e.target.value })}
            className="h-9 text-sm"
          />
        </div>
        <div className="space-y-1.5">
          <Label>Subject</Label>
          <Input
            ref={subjectRef}
            defaultValue={data.subject ?? ""}
            onBlur={(e) => headerMutation.mutate({ subject: e.target.value })}
            className="h-9 text-sm"
          />
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label>Line Items</Label>
          {data.mode === "sor" ? (
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => setSorDialogOpen(true)}
            >
              <Plus className="w-3.5 h-3.5" /> Add from SoR
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() =>
                // unitPrice is a Postgres numeric, carried as a string
                addMutation.mutate({ description: "", qty: "1", unitPrice: "0" })
              }
            >
              <Plus className="w-3.5 h-3.5" /> Add Line
            </Button>
          )}
        </div>
        <div className="border rounded-lg overflow-hidden">
          <table className="w-full text-xs">
            <thead className="bg-muted/50">
              <tr>
                <th className="text-left px-2 py-1.5 font-medium text-muted-foreground w-20">
                  Code
                </th>
                <th className="text-left px-2 py-1.5 font-medium text-muted-foreground">
                  Description
                </th>
                <th className="text-right px-2 py-1.5 font-medium text-muted-foreground w-20">
                  Unit Qty
                </th>
                <th className="text-left px-2 py-1.5 font-medium text-muted-foreground w-20">
                  Unit
                </th>
                <th className="text-right px-2 py-1.5 font-medium text-muted-foreground w-28">
                  Unit Price
                </th>
                <th className="text-right px-2 py-1.5 font-medium text-muted-foreground w-28 pr-3">
                  Total
                </th>
                <th className="w-8"></th>
              </tr>
            </thead>
            <tbody>
              {data.lineItems.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="text-center py-6 text-muted-foreground"
                  >
                    No line items yet.
                  </td>
                </tr>
              )}
              {data.lineItems.map((line) => (
                <LineRow
                  key={line.id}
                  line={line}
                  onUpdate={(patch) =>
                    updateLineMutation.mutate({ lineId: line.id, patch })
                  }
                  onDelete={() => deleteLineMutation.mutate(line.id)}
                />
              ))}
            </tbody>
            {data.lineItems.length > 0 && (
              <tfoot>
                <tr className="border-t border-border bg-muted/30">
                  <td
                    colSpan={5}
                    className="text-right px-2 py-2 font-semibold"
                  >
                    TOTAL (RM)
                  </td>
                  <td className="text-right px-2 py-2 pr-3 font-semibold">
                    {money(total)}
                  </td>
                  <td></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      <div className="initial-quotation-print-area">
        <InitialQuotationDocument quotation={data} lineItems={data.lineItems} />
      </div>

      {data.mode === "sor" && data.referenceContractId && (
        <AddSorLineDialog
          contractId={data.referenceContractId}
          open={sorDialogOpen}
          onOpenChange={setSorDialogOpen}
          // The dialog works in numbers (SoR rates are numeric); the API
          // carries unitPrice as a Postgres numeric string, so convert at
          // the boundary rather than making the dialog stringly-typed.
          onAdd={(line) =>
            addMutation.mutate({ ...line, unitPrice: String(line.unitPrice) })
          }
        />
      )}
    </div>
  );
}
