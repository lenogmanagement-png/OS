import { useState, useMemo } from "react";
import { createPortal } from "react-dom";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Printer, FileText } from "lucide-react";
import { printArea } from "@/lib/print-utils";
import { usePresentationMode } from "@/components/presentation-mode";
import lenogHeader from "@/assets/lenog-header.jpg";

const MYR = (n: number | null | undefined) =>
  n == null
    ? "—"
    : "RM " +
      n.toLocaleString("en-MY", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

function monthLabel(key: string) {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-MY", {
    month: "short",
    year: "numeric",
  });
}

type SrfLike = {
  id: number;
  poValue?: number | null;
  poDate?: string | null;
  invoiceAmount?: number | null;
  invoiceDate?: string | null;
  dateStart?: string | null;
  createdAt?: string | null;
  cancelled?: boolean | null;
};

export function ContractReportDialog({
  contract,
  srfs,
  rollup,
  open,
  onOpenChange,
}: {
  contract: {
    ctrNumber?: string | null;
    client?: string | null;
    description?: string | null;
    contractStartDate?: string | null;
    contractEndDate?: string | null;
    acv?: number | null;
  };
  srfs: SrfLike[];
  rollup: {
    totalPo: number;
    totalInvoiced: number;
    totalCost: number;
    margin: number | null;
    received: number;
    ongoing: number;
    closed: number;
    cancelled: number;
  };
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { presenting } = usePresentationMode();
  const [generated, setGenerated] = useState(false);
  const today = new Date().toLocaleDateString("en-MY", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  // PO vs Invoice by month — a simple, print-reliable bar chart built with
  // plain divs (Recharts' ResponsiveContainer has known print-sizing
  // quirks; this avoids that entirely, same reasoning as everywhere else
  // this app prints something).
  //
  // Both series are keyed on the SRF's START month (dateStart, falling back
  // to createdAt), the same key the commercial dashboard uses everywhere.
  // Keying PO on its PO date and the invoice on its invoice date split one
  // job across two bars, so a month's pair never described the same set of
  // SRFs and the gap between the bars read as a variance that wasn't there.
  const monthly = useMemo(() => {
    const map = new Map<string, { po: number; invoice: number }>();
    for (const s of srfs) {
      if (s.cancelled) continue;
      const po = s.poDate && s.poValue ? s.poValue : 0;
      const invoice = s.invoiceDate && s.invoiceAmount ? s.invoiceAmount : 0;
      // An SRF with neither figure yet would otherwise open an empty bar on
      // its start month, which the PO/invoice keys never produced.
      if (!po && !invoice) continue;
      const key = (s.dateStart || s.createdAt || "").slice(0, 7);
      if (!key) continue;
      const e = map.get(key) ?? { po: 0, invoice: 0 };
      e.po += po;
      e.invoice += invoice;
      map.set(key, e);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, v]) => ({ month: monthLabel(key), ...v }));
  }, [srfs]);
  const maxMonthly = Math.max(
    1,
    ...monthly.map((m) => Math.max(m.po, m.invoice)),
  );

  const acvUtilization =
    contract.acv && contract.acv > 0
      ? Math.min(100, Math.round((rollup.totalInvoiced / contract.acv) * 100))
      : null;

  function handlePrint() {
    printArea("contract-report");
  }

  const documentContent = (
    <div
      className="bg-white text-black"
      style={{ width: "1050px", fontFamily: "Arial, sans-serif" }}
    >
      <img
        src={lenogHeader}
        alt="Lenog"
        style={{ width: "100%", display: "block" }}
      />
      <div style={{ textAlign: "center", margin: "16px 0 20px" }}>
        <p style={{ fontSize: "18px", fontWeight: 700, margin: 0 }}>
          Contract Analysis Report
        </p>
        <p style={{ fontSize: "11px", color: "#666", margin: "4px 0 0" }}>
          Generated {today}
        </p>
      </div>

      {/* Contract identification */}
      <table
        style={{
          width: "100%",
          borderCollapse: "collapse",
          fontSize: "11px",
          marginBottom: "20px",
        }}
      >
        <tbody>
          <tr>
            <td
              style={{
                padding: "4px 8px",
                fontWeight: 700,
                width: "140px",
                border: "1px solid #ddd",
                background: "#f7f7f7",
              }}
            >
              CTR Number
            </td>
            <td style={{ padding: "4px 8px", border: "1px solid #ddd" }}>
              {contract.ctrNumber || "—"}
            </td>
            <td
              style={{
                padding: "4px 8px",
                fontWeight: 700,
                width: "140px",
                border: "1px solid #ddd",
                background: "#f7f7f7",
              }}
            >
              Client
            </td>
            <td style={{ padding: "4px 8px", border: "1px solid #ddd" }}>
              {contract.client || "—"}
            </td>
          </tr>
          <tr>
            <td
              style={{
                padding: "4px 8px",
                fontWeight: 700,
                border: "1px solid #ddd",
                background: "#f7f7f7",
              }}
            >
              Description
            </td>
            <td
              style={{ padding: "4px 8px", border: "1px solid #ddd" }}
              colSpan={3}
            >
              {contract.description || "—"}
            </td>
          </tr>
          <tr>
            <td
              style={{
                padding: "4px 8px",
                fontWeight: 700,
                border: "1px solid #ddd",
                background: "#f7f7f7",
              }}
            >
              Contract Period
            </td>
            <td style={{ padding: "4px 8px", border: "1px solid #ddd" }}>
              {contract.contractStartDate || "—"} to{" "}
              {contract.contractEndDate || "—"}
            </td>
            <td
              style={{
                padding: "4px 8px",
                fontWeight: 700,
                border: "1px solid #ddd",
                background: "#f7f7f7",
              }}
            >
              ACV
            </td>
            <td style={{ padding: "4px 8px", border: "1px solid #ddd" }}>
              {contract.acv != null ? MYR(contract.acv) : "—"}
            </td>
          </tr>
        </tbody>
      </table>

      {/* Key financial metrics */}
      <p style={{ fontSize: "13px", fontWeight: 700, margin: "0 0 8px" }}>
        Financial Summary
      </p>
      <div style={{ display: "flex", gap: "10px", marginBottom: "20px" }}>
        {[
          { label: "Total PO Value", val: MYR(rollup.totalPo) },
          { label: "Total Invoiced", val: MYR(rollup.totalInvoiced) },
          // Dropped from the printed report too while presenting — a report
          // handed across a table is the same disclosure as a screen.
          ...(presenting
            ? []
            : [
                { label: "Total Cost", val: MYR(rollup.totalCost) },
                {
                  label: "Profit",
                  val: MYR(rollup.totalInvoiced - rollup.totalCost),
                },
                {
                  label: "Margin",
                  val:
                    rollup.margin != null
                      ? `${(rollup.margin * 100).toFixed(1)}%`
                      : "—",
                },
              ]),
          {
            label: "ACV Utilization",
            val: acvUtilization != null ? `${acvUtilization}%` : "—",
          },
        ].map((m) => (
          <div
            key={m.label}
            style={{
              flex: 1,
              border: "1px solid #ddd",
              borderRadius: "4px",
              padding: "8px",
              textAlign: "center",
            }}
          >
            <p
              style={{
                fontSize: "9px",
                color: "#888",
                textTransform: "uppercase",
                margin: 0,
              }}
            >
              {m.label}
            </p>
            <p style={{ fontSize: "13px", fontWeight: 700, margin: "4px 0 0" }}>
              {m.val}
            </p>
          </div>
        ))}
      </div>

      {/* SRF status summary */}
      <p style={{ fontSize: "13px", fontWeight: 700, margin: "0 0 8px" }}>
        SRF Status Summary
      </p>
      <div style={{ display: "flex", gap: "10px", marginBottom: "20px" }}>
        {[
          { label: "Total SRFs", val: rollup.received, color: "#333" },
          { label: "Closed", val: rollup.closed, color: "#16a34a" },
          { label: "Ongoing", val: rollup.ongoing, color: "#ca8a04" },
          { label: "Cancelled", val: rollup.cancelled, color: "#dc2626" },
        ].map((m) => (
          <div
            key={m.label}
            style={{
              flex: 1,
              border: "1px solid #ddd",
              borderRadius: "4px",
              padding: "8px",
              textAlign: "center",
            }}
          >
            <p
              style={{
                fontSize: "9px",
                color: "#888",
                textTransform: "uppercase",
                margin: 0,
              }}
            >
              {m.label}
            </p>
            <p
              style={{
                fontSize: "16px",
                fontWeight: 700,
                margin: "4px 0 0",
                color: m.color,
              }}
            >
              {m.val}
            </p>
          </div>
        ))}
      </div>

      {/* PO vs Invoice by month — plain-div bar chart, reliable to print */}
      {monthly.length > 0 && (
        <>
          <p style={{ fontSize: "13px", fontWeight: 700, margin: "0 0 8px" }}>
            PO Value vs Invoiced, by Month
          </p>
          <div
            style={{
              display: "flex",
              alignItems: "flex-end",
              gap: "14px",
              height: "140px",
              borderBottom: "1px solid #ccc",
              marginBottom: "4px",
              padding: "0 4px",
            }}
          >
            {monthly.map((m) => (
              <div
                key={m.month}
                style={{
                  flex: 1,
                  display: "flex",
                  alignItems: "flex-end",
                  justifyContent: "center",
                  gap: "3px",
                  height: "100%",
                }}
              >
                <div
                  style={{
                    width: "40%",
                    height: `${Math.max(2, (m.po / maxMonthly) * 100)}%`,
                    background: "#3b82f6",
                    borderRadius: "2px 2px 0 0",
                  }}
                  title={`PO: ${MYR(m.po)}`}
                />
                <div
                  style={{
                    width: "40%",
                    height: `${Math.max(2, (m.invoice / maxMonthly) * 100)}%`,
                    background: "#111827",
                    borderRadius: "2px 2px 0 0",
                  }}
                  title={`Invoiced: ${MYR(m.invoice)}`}
                />
              </div>
            ))}
          </div>
          <div
            style={{
              display: "flex",
              gap: "14px",
              padding: "0 4px",
              marginBottom: "8px",
            }}
          >
            {monthly.map((m) => (
              <div
                key={m.month}
                style={{
                  flex: 1,
                  textAlign: "center",
                  fontSize: "8px",
                  color: "#666",
                }}
              >
                {m.month}
              </div>
            ))}
          </div>
          <div
            style={{
              display: "flex",
              gap: "16px",
              fontSize: "10px",
              marginBottom: "20px",
            }}
          >
            <span>
              <span
                style={{
                  display: "inline-block",
                  width: "10px",
                  height: "10px",
                  background: "#3b82f6",
                  marginRight: "4px",
                  verticalAlign: "middle",
                }}
              />
              PO Value
            </span>
            <span>
              <span
                style={{
                  display: "inline-block",
                  width: "10px",
                  height: "10px",
                  background: "#111827",
                  marginRight: "4px",
                  verticalAlign: "middle",
                }}
              />
              Invoiced
            </span>
          </div>
        </>
      )}

      <div
        style={{
          borderTop: "1px solid #ddd",
          paddingTop: "10px",
          marginTop: "20px",
          fontSize: "9px",
          color: "#888",
          textAlign: "center",
        }}
      >
        Prepared by LENOG SDN BHD — this report is generated from live system
        data as of {today}.
      </div>
    </div>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) setGenerated(false);
      }}
    >
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Contract Analysis Report</DialogTitle>
          <DialogDescription>
            A client-ready summary of this contract's financials and SRF status,
            generated from live data. Print it (or "Save as PDF" in the print
            dialog) to share.
          </DialogDescription>
        </DialogHeader>

        {!generated ? (
          <div className="flex flex-col items-center justify-center py-10 gap-3">
            <FileText className="w-10 h-10 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground text-center max-w-sm">
              This pulls together the contract's financial summary, SRF status
              breakdown, and a PO vs Invoice trend into a single printable
              report.
            </p>
            <Button onClick={() => setGenerated(true)} className="gap-2">
              <FileText className="w-4 h-4" /> Generate Report
            </Button>
          </div>
        ) : (
          <>
            <div className="flex justify-end">
              <Button onClick={handlePrint} className="gap-2">
                <Printer className="w-4 h-4" /> Print / Save as PDF
              </Button>
            </div>
            <div className="border border-border rounded-lg overflow-auto bg-muted/20 p-4">
              <div
                style={{
                  transform: "scale(0.7)",
                  transformOrigin: "top left",
                  width: "1050px",
                }}
              >
                {documentContent}
              </div>
            </div>
            {createPortal(
              <div
                className="contract-report-print-area"
                style={{
                  position: "fixed",
                  top: 0,
                  left: 0,
                  opacity: 0,
                  pointerEvents: "none",
                  zIndex: -1,
                }}
              >
                {documentContent}
              </div>,
              document.body,
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
