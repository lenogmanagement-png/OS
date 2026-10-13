import { Router, type IRouter } from "express";
import { requireModule } from "../middlewares/auth";
import reportHtml from "../../../../operation-report-test/Departmental_OKR_Report (1).html";

const router: IRouter = Router();

// Mounted below requireAuth in routes/index.ts. The document itself needs
// the module gate too: hiding a sidebar item cannot protect a direct URL.
router.get(
  "/operation-report/document",
  requireModule("operation_report"),
  (_req, res) => {
    res.set({
      "Cache-Control": "private, no-store",
      "Content-Disposition": 'inline; filename="LENOG-Operation-Report.html"',
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Referrer-Policy": "no-referrer",
      // The report uses inline scripts, event handlers, styles and a data-URI
      // logo. It needs no network access. This is a fixed, trusted asset:
      // same-origin document access lets the OPS wrapper detect load errors
      // and print without altering the report or injecting bridge scripts.
      "Content-Security-Policy": [
        "default-src 'none'",
        "script-src 'unsafe-inline'",
        "style-src 'unsafe-inline'",
        "img-src data:",
        "connect-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'self'",
      ].join("; "),
    });
    res.type("html").send(reportHtml);
  },
);

export default router;
