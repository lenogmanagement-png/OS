import { useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { FileText, Plus, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SearchableSelect } from "@/components/searchable-select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  listInitialQuotations,
  createInitialQuotation,
  deleteInitialQuotation,
} from "@/lib/initial-quotation-api";

type ContractOption = {
  id: number;
  ctrNumber: string | null;
  description: string | null;
};

async function fetchJson(url: string) {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json();
}

export default function InitialQuotation() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [contractId, setContractId] = useState("");
  const [mode, setMode] = useState<"sor" | "free_text">("sor");

  const { data: quotations, isLoading } = useQuery({
    queryKey: ["initial-quotations"],
    queryFn: listInitialQuotations,
  });

  const { data: contracts } = useQuery({
    queryKey: ["initial-quotation-contracts"],
    queryFn: () => fetchJson("/api/contracts") as Promise<ContractOption[]>,
    enabled: dialogOpen,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createInitialQuotation({
        referenceContractId: mode === "sor" ? Number(contractId) : null,
        mode,
      }),
    onSuccess: (row) => {
      setDialogOpen(false);
      setContractId("");
      setMode("sor");
      queryClient.invalidateQueries({ queryKey: ["initial-quotations"] });
      setLocation(`/initial-quotation/${row.id}`);
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to create",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteInitialQuotation,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["initial-quotations"] });
      toast({ title: "Quotation deleted" });
    },
  });

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold flex items-center gap-2">
            <FileText className="w-5 h-5 text-primary" />
            Initial Quotation
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Standalone quotations — separate from the SRF pipeline entirely.
            Nothing here creates a contract or SRF record.
          </p>
        </div>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button className="gap-1.5">
              <Plus className="w-3.5 h-3.5" /> New Quotation
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>New Initial Quotation</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <label className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg border border-border hover:bg-muted/40 cursor-pointer transition-colors">
                  <input
                    type="radio"
                    name="mode"
                    checked={mode === "sor"}
                    onChange={() => setMode("sor")}
                    className="mt-1"
                  />
                  <span>
                    <span className="text-sm font-medium block leading-tight">
                      Follow Contract SoR
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      Pick a contract, add lines from its Schedule of Rates.
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg border border-border hover:bg-muted/40 cursor-pointer transition-colors">
                  <input
                    type="radio"
                    name="mode"
                    checked={mode === "free_text"}
                    onChange={() => {
                      setMode("free_text");
                      setContractId("");
                    }}
                    className="mt-1"
                  />
                  <span>
                    <span className="text-sm font-medium block leading-tight">
                      Free Text
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      Type every line item by hand, no rate lookup.
                    </span>
                  </span>
                </label>
              </div>
              {mode === "sor" && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                    Contract
                  </label>
                  <SearchableSelect
                    value={contractId}
                    onChange={setContractId}
                    options={(contracts ?? []).map((c) => ({
                      value: String(c.id),
                      label: `${c.ctrNumber || `#${c.id}`}${c.description ? ` — ${c.description}` : ""}`,
                    }))}
                    placeholder="Select a contract…"
                    searchPlaceholder="Search by CTR number or description…"
                    emptyText="No matching contract."
                  />
                </div>
              )}
            </div>
            <DialogFooter>
              <Button
                disabled={
                  (mode === "sor" && !contractId) || createMutation.isPending
                }
                onClick={() => createMutation.mutate()}
              >
                {createMutation.isPending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  "Create & Start"
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="border rounded-lg divide-y divide-border">
        {isLoading && (
          <div className="p-8 text-center text-sm text-muted-foreground">
            Loading…
          </div>
        )}
        {!isLoading && quotations?.length === 0 && (
          <div className="p-8 text-center text-sm text-muted-foreground">
            No quotations yet.
          </div>
        )}
        {quotations?.map((q) => (
          <div
            key={q.id}
            className="flex items-center justify-between px-4 py-3 hover:bg-muted/30 cursor-pointer"
            onClick={() => setLocation(`/initial-quotation/${q.id}`)}
          >
            <div>
              <p className="text-sm font-medium">
                {q.quotationNo || `Draft #${q.id}`}
                {q.subject && (
                  <span className="text-muted-foreground font-normal">
                    {" "}
                    — {q.subject}
                  </span>
                )}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {q.mode === "sor" ? "Follows Contract SoR" : "Free Text"} ·{" "}
                {new Date(q.createdAt).toLocaleDateString("en-MY", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={q.status === "final" ? "default" : "secondary"}>
                {q.status}
              </Badge>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  if (confirm("Delete this quotation?"))
                    deleteMutation.mutate(q.id);
                }}
                className="text-muted-foreground hover:text-destructive transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
