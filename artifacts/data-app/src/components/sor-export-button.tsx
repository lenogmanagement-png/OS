import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { exportSor } from "@/lib/sor-export";

export function SorExportButton({
  sorType,
  contractId,
  data,
  disabled,
}: {
  sorType: string;
  contractId: number;
  data: { itemDescription: string; [key: string]: unknown }[];
  disabled?: boolean;
}) {
  const { toast } = useToast();
  return (
    <Button
      size="sm"
      variant="outline"
      className="gap-1.5 h-7 text-xs"
      disabled={disabled || data.length === 0}
      title="Export all saved positions and rates to Excel"
      onClick={() => {
        try {
          exportSor(sorType, contractId, data);
        } catch {
          toast({
            title: "Failed to export Schedule of Rate",
            variant: "destructive",
          });
        }
      }}
    >
      <Download className="w-3.5 h-3.5" /> Export Excel
    </Button>
  );
}
