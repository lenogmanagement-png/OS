import type { Lesson, PlannedLesson } from "../types";
import { basicsLesson } from "./basics";
import { contractRecordLesson } from "./contract-record";
import { systemLesson } from "./system";
import { facilityLesson } from "./facility";
import { hrAdminLesson } from "./hr-admin";
import { oebtLesson } from "./oebt";
import { operationReportLesson } from "./operation-report";
import { dashboardBoardLesson } from "./dashboard-board";
import { weeklyProgressLesson } from "./weekly-progress";
import { quotationsLesson } from "./quotations";
import { contractWorkspaceTabsLesson } from "./contract-workspace-tabs";
import { srfJobCompletionLesson } from "./srf-job-completion";
import { srfInvoicePaymentLesson } from "./srf-invoice-payment";

/** Built lessons, in the order the picker suggests them. */
export const LESSONS: Lesson[] = [
  basicsLesson,
  contractRecordLesson,
  srfJobCompletionLesson,
  srfInvoicePaymentLesson,
  quotationsLesson,
  contractWorkspaceTabsLesson,
  weeklyProgressLesson,
  dashboardBoardLesson,
  hrAdminLesson,
  oebtLesson,
  operationReportLesson,
  facilityLesson,
  systemLesson,
];

/**
 * Lessons still to build. Only super admins see them in the picker, marked
 * "Coming soon", so nobody else is offered a lesson they cannot start.
 * Every planned lesson is built as of 2026-12-10; add an entry here before
 * building a new one if it should be previewed. Admin screens are
 * deliberately not taught (decision 2026-12-10).
 */
export const PLANNED_LESSONS: PlannedLesson[] = [];

export function findLesson(id: string): Lesson | undefined {
  return LESSONS.find((l) => l.id === id);
}
