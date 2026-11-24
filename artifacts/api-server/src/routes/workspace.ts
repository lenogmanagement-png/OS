import { Router, type IRouter } from "express";
import { eq, isNull, or } from "drizzle-orm";
import { db, contractsTable } from "@workspace/db";
import { closedContractIds, isJobCompleted } from "../lib/srfRules";
import { canAdministerContracts } from "../middlewares/auth";

const router: IRouter = Router();

type TaskItem = {
  id: number;
  srfReference: string | null;
  ctrNumber: string | null;
  description: string | null;
  daysWaiting: number;
};

type TaskCategory = {
  key: string;
  label: string;
  count: number;
  color: "purple" | "blue" | "pink" | "orange" | "emerald" | "rose";
  icon:
    | "approval"
    | "quotation"
    | "po"
    | "job"
    | "mcs"
    | "invoice"
    | "payment"
    | "submission";
  stage: number; // which SRF stage to land on when a task is opened
  items: TaskItem[];
};

function daysSince(d: Date | string | null): number {
  if (!d) return 0;
  const then = new Date(d).getTime();
  return Math.max(0, Math.floor((Date.now() - then) / 86400000));
}

function toItem(r: typeof contractsTable.$inferSelect): TaskItem {
  return {
    id: r.id,
    srfReference: r.srfReference,
    ctrNumber: r.ctrNumber,
    description: r.description,
    daysWaiting: daysSince(r.updatedAt),
  };
}

router.get("/workspace/tasks", async (req, res): Promise<void> => {
  const user = req.user;
  if (!user) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  // A DC super admin is a super admin inside Contract Management, and this
  // whole page is Contract Management — so they see the same categories,
  // including the MCS approval queue they can now act on.
  const isSuperAdmin = canAdministerContracts(user);
  // Delegation model: Finance owns Quotation, Payment & Invoice. Contract
  // Management owns SRF, PO, Job Progress, MCS, CWC, Supporting Documents
  // & Submission. A super admin sees every category, including MCS
  // approval, which only a super admin can act on regardless of department.
  const isFinance = isSuperAdmin || user.department === "Finance";
  const isContractMgmt = isSuperAdmin || user.department === "Operation";

  // Classify each contract using the full set of SRFs before building any queue.
  const rows = await db
    .select()
    .from(contractsTable)
    .where(
      or(
        isNull(contractsTable.parentContractId),
        eq(contractsTable.cancelled, false),
      ),
    );
  const closed = closedContractIds(rows);
  const allSrfs = rows.filter(
    (row) => row.parentContractId != null && !row.cancelled && !closed.has(row.parentContractId),
  );

  const categories: TaskCategory[] = [];

  if (isContractMgmt) {
    const poNeeded = allSrfs.filter((r) => !r.poNo || !r.poValue);
    categories.push({
      key: "po_pending",
      label: "New SRF — PO Pending",
      count: poNeeded.length,
      color: "purple",
      icon: "po",
      stage: 3,
      items: poNeeded.map(toItem),
    });

    const jobPending = allSrfs.filter(
      (r) => r.poNo && r.poValue && !isJobCompleted(r),
    );
    categories.push({
      key: "job_pending",
      label: "Job Progress Pending",
      count: jobPending.length,
      color: "blue",
      icon: "job",
      stage: 4,
      items: jobPending.map(toItem),
    });

    const submissionPending = allSrfs.filter(
      (r) =>
        isJobCompleted(r) &&
        r.mcsApproved === true &&
        r.srfSubmission !== "Complete",
    );
    categories.push({
      key: "submission_pending",
      label: "Submission Pending",
      count: submissionPending.length,
      color: "pink",
      icon: "submission",
      stage: 6,
      items: submissionPending.map(toItem),
    });
  }

  if (isSuperAdmin) {
    // "Finalised" is the Fixed SoR MCS stage's waiting-for-approval state.
    const mcsPending = allSrfs.filter(
      (r) =>
        r.mcsDocStatus === "Pending Approval" || r.mcsDocStatus === "Finalised",
    );
    categories.push({
      key: "mcs_approval",
      label: "MCS Pending Approval",
      count: mcsPending.length,
      color: "orange",
      icon: "approval",
      stage: 4,
      items: mcsPending.map(toItem),
    });
  }

  if (isFinance) {
    const quotationPending = allSrfs.filter(
      (r) => !r.quotationValue || Number(r.quotationValue) === 0,
    );
    categories.push({
      key: "quotation_pending",
      label: "Quotation Pending",
      count: quotationPending.length,
      color: "purple",
      icon: "quotation",
      stage: 2,
      items: quotationPending.map(toItem),
    });

    const invoicePending = allSrfs.filter(
      (r) => r.srfSubmission === "Pending Invoice",
    );
    categories.push({
      key: "invoice_pending",
      label: "Pending Invoice",
      count: invoicePending.length,
      color: "pink",
      icon: "invoice",
      stage: 5,
      items: invoicePending.map(toItem),
    });

    // "Paid" is never an actual value — this app only ever writes
    // "Sent for Payment" or "Received Payment". Comparing against it made
    // this condition always true, so every invoiced SRF showed up as
    // Payment Pending even after the payment had been received.
    const paymentPending = allSrfs.filter(
      (r) => r.invoiceNo && r.paymentStatus !== "Received Payment",
    );
    categories.push({
      key: "payment_pending",
      label: "Payment Pending",
      count: paymentPending.length,
      color: "rose",
      icon: "payment",
      stage: 6,
      items: paymentPending.map(toItem),
    });
  }

  res.json({ categories });
});

export default router;
