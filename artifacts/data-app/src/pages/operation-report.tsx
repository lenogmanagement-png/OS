import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Printer, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isTutorialActive } from "@/tutorial/mode";
import { tutorialOperationReportHtml } from "@/tutorial/fixtures/operation-report";

const DOCUMENT_URL = "/api/operation-report/document";

export default function OperationReport() {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const restorePrintRef = useRef<(() => void) | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [error, setError] = useState("");

  const printReport = useCallback(() => {
    const reportWindow = frameRef.current?.contentWindow;
    if (!reportWindow || status !== "ready") return;
    // Print the report's own document and print styles, without OPS chrome.
    // Chromium derives the PDF filename from the hosting tab, even for an
    // iframe print. Preserve the original report title for that filename.
    restorePrintRef.current?.();
    const previousTitle = document.title;
    const restore = () => {
      document.title = previousTitle;
      reportWindow.removeEventListener("afterprint", restore);
      if (restorePrintRef.current === restore) restorePrintRef.current = null;
    };
    restorePrintRef.current = restore;
    reportWindow.addEventListener("afterprint", restore, { once: true });
    document.title = reportWindow.document.title;
    try {
      reportWindow.focus();
      reportWindow.print();
    } catch {
      restore();
    }
  }, [status]);

  useEffect(() => () => restorePrintRef.current?.(), []);

  useEffect(() => {
    if (status !== "loading") return;
    const timeout = window.setTimeout(() => {
      setError("The report is taking too long to load. Please try again.");
      setStatus("error");
    }, 30_000);
    return () => window.clearTimeout(timeout);
  }, [attempt, status]);

  useEffect(() => {
    if (status !== "ready") return;
    const reportWindow = frameRef.current?.contentWindow;
    const onPrintShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "p") {
        event.preventDefault();
        printReport();
      }
    };
    window.addEventListener("keydown", onPrintShortcut);
    reportWindow?.addEventListener("keydown", onPrintShortcut);
    return () => {
      window.removeEventListener("keydown", onPrintShortcut);
      reportWindow?.removeEventListener("keydown", onPrintShortcut);
    };
  }, [status, printReport]);

  function onFrameLoad() {
    try {
      const doc = frameRef.current?.contentDocument;
      // iframe load fires for HTTP errors too. Check that the original
      // script rendered the report, rather than treating a 401/403 as ready.
      if (!doc?.querySelector("#page-EXEC .page-header")) {
        let message = "Unable to load the report. Please try again.";
        try {
          const response = JSON.parse(doc?.body?.textContent || "");
          if (typeof response.error === "string") message = response.error;
        } catch {
          // A proxy/network error may return HTML instead of the API's JSON.
        }
        setError(message);
        setStatus("error");
        return;
      }
      setError("");
      setStatus("ready");
    } catch {
      setError("Unable to load the report. Please try again.");
      setStatus("error");
    }
  }

  function retry() {
    setError("");
    setStatus("loading");
    setAttempt((value) => value + 1);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b bg-card px-4 py-2">
        <h1 className="text-sm font-semibold">Operation Report</h1>
        <Button
          size="sm"
          variant="outline"
          disabled={status !== "ready"}
          onClick={printReport}
        >
          <Printer className="mr-2 h-4 w-4" />
          Print report
        </Button>
      </div>
      <div className="relative min-h-0 flex-1 bg-white">
        <iframe
          key={attempt}
          ref={frameRef}
          // During a tutorial lesson the frame shows an invented sample
          // instead: a frame load is a plain navigation, which the
          // tutorial's request sandbox cannot answer.
          {...(isTutorialActive()
            ? { srcDoc: tutorialOperationReportHtml() }
            : { src: DOCUMENT_URL })}
          title="Departmental Operation Report"
          referrerPolicy="no-referrer"
          className="h-full w-full border-0"
          style={{ visibility: status === "ready" ? "visible" : "hidden" }}
          onLoad={onFrameLoad}
          onError={() => {
            setError("Unable to load the report. Please try again.");
            setStatus("error");
          }}
        />
        {status === "loading" && (
          <div
            className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-slate-600"
            role="status"
          >
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading Operation Report…
          </div>
        )}
        {status === "error" && (
          <div
            className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center"
            role="alert"
          >
            <p className="text-sm text-slate-700">{error}</p>
            <Button size="sm" variant="outline" onClick={retry}>
              <RefreshCw className="mr-2 h-4 w-4" />
              Retry
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
