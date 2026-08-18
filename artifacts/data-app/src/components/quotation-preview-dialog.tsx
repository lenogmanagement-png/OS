import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { QuotationDocument } from "@/components/quotation-document";

async function fetchJson(url: string) {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json();
}

/**
 * Given only an SRF reference (all the quotation running number registry
 * has), this chains three lookups to gather what QuotationDocument
 * actually needs: search (to resolve the reference to an id and its
 * parentContractId in one shot), the full SRF record (for quotationNo,
 * quotationDate, description, etc.), and the parent contract (for
 * sorType, which only lives there, not on the SRF itself).
 */
export function QuotationPreviewDialog({
  srfReference,
  open,
  onOpenChange,
}: {
  srfReference: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const searchQuery = useQuery({
    queryKey: ["quotation-preview-search", srfReference],
    queryFn: () =>
      fetchJson(`/api/search?q=${encodeURIComponent(srfReference!)}`),
    enabled: open && !!srfReference,
  });
  const match = (searchQuery.data as any[] | undefined)?.find(
    (r) => r.srfReference === srfReference,
  );

  const recordQuery = useQuery({
    queryKey: ["quotation-preview-record", match?.id],
    queryFn: () => fetchJson(`/api/contracts/${match.id}`),
    enabled: open && !!match?.id,
  });

  const parentId =
    recordQuery.data?.parentContractId ?? match?.parentContractId;
  const parentQuery = useQuery({
    queryKey: ["quotation-preview-parent", parentId],
    queryFn: () => fetchJson(`/api/contracts/${parentId}`),
    enabled: open && !!parentId,
  });

  const loading =
    searchQuery.isLoading ||
    (!!match?.id && recordQuery.isLoading) ||
    (!!parentId && parentQuery.isLoading);
  const notFound = open && searchQuery.isSuccess && !match;
  const record = recordQuery.data;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Quotation Preview — {srfReference}</DialogTitle>
        </DialogHeader>
        {loading && (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading quotation…
          </div>
        )}
        {notFound && (
          <div className="py-16 text-center text-sm text-muted-foreground">
            No SRF record found for {srfReference}. It may have been deleted
            since this quotation number was generated.
          </div>
        )}
        {!loading && record && (
          <QuotationDocument
            contractId={record.id}
            parentContractId={record.parentContractId}
            ctrNumber={record.ctrNumber}
            quotationNo={record.quotationNo}
            quotationDate={record.quotationDate}
            srfReference={record.srfReference}
            description={record.description}
            quotationAttention={record.quotationAttention}
            // A master contract has no parent to inherit from — fall back to
            // its own type rather than silently rendering as Fixed SoR.
            sorType={parentQuery.data?.sorType ?? record.sorType}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
