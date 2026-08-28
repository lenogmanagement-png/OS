import { useCallback, useState } from "react";
import { FileDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  printArea,
  whenPrintAssetsReady,
  type PrintAreaKind,
} from "@/lib/print-utils";

/**
 * How long the newly-mounted tab panels get to lay out before the page is
 * handed to the printer.
 *
 * Two things need the time. Recharts sizes its plots from the measured width
 * of their container, so a panel only produces a real chart once it has been
 * laid out on screen at least once — this is why the export mounts every tab
 * visibly rather than printing a hidden copy. And the bars, lines and arcs
 * animate in over roughly 1.5s from nothing, so printing earlier catches
 * half-grown bars or empty plots.
 */
const RENDER_SETTLE_MS = 1700;

/**
 * "Export PDF" for a tabbed dashboard.
 *
 * There is no PDF library involved: this drives the browser's own print →
 * "Save as PDF", the same route every other document in the app takes (see
 * lib/print-utils.tsx). What it adds on top is the two things a dashboard
 * needs that a single-sheet document doesn't:
 *
 *  1. **Every tab, not just the open one.** Radix unmounts the panels you
 *     aren't looking at, so `onPrepare(true)` asks the page to force-mount
 *     them all and the print stylesheet gives each its own page.
 *  2. **Light theme.** Charts read the resolved theme when they render
 *     (useIsDark), and a dark dashboard prints as a sheet of near-black
 *     panels. The <html> class is swapped directly rather than through
 *     ThemeProvider so the user's own preference is never written over —
 *     it is put back the moment the print dialog closes.
 */
export function DashboardPdfButton({
  kind,
  fileName,
  onPrepare,
  label = "Export PDF",
}: {
  kind: PrintAreaKind;
  /** Seeds the browser's "Save as" name — no extension. */
  fileName: string;
  /**
   * Called with true while the page must render every tab panel, and false
   * once printing is over. The page is expected to force-mount its tabs.
   */
  onPrepare: (preparing: boolean) => void;
  label?: string;
}) {
  const [preparing, setPreparing] = useState(false);

  const run = useCallback(async () => {
    if (preparing) return;
    setPreparing(true);
    onPrepare(true);

    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    if (wasDark) {
      root.classList.remove("dark");
      root.classList.add("light");
    }

    let restored = false;
    const restore = () => {
      if (restored) return;
      restored = true;
      if (wasDark) {
        root.classList.remove("light");
        root.classList.add("dark");
      }
      onPrepare(false);
      setPreparing(false);
    };

    try {
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      await new Promise((r) => window.setTimeout(r, RENDER_SETTLE_MS));
      await whenPrintAssetsReady(`.${kind}-print-area`);
      window.addEventListener("afterprint", restore, { once: true });
      // Safety net, matching printArea's own: if a browser never fires
      // afterprint the page must not stay stuck in its print layout.
      window.setTimeout(restore, 60_000);
      printArea(kind, { isolate: true, fileName });
    } catch {
      restore();
    }
  }, [preparing, kind, fileName, onPrepare]);

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={run}
      disabled={preparing}
      // The button is inside the print area, so it has to take itself out.
      className="h-8 gap-1.5 text-[11px] print:hidden"
      title="Opens the browser's print dialog with every tab laid out — choose “Save as PDF”"
    >
      {preparing ? (
        <>
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Preparing…
        </>
      ) : (
        <>
          <FileDown className="w-3.5 h-3.5" /> {label}
        </>
      )}
    </Button>
  );
}
