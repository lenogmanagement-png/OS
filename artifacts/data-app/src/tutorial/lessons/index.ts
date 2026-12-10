import type { Lesson, PlannedLesson } from "../types";
import { basicsLesson } from "./basics";
import { contractRecordLesson } from "./contract-record";

/** Built lessons, in the order the picker suggests them. */
export const LESSONS: Lesson[] = [basicsLesson, contractRecordLesson];

/**
 * Lessons still to build, shown as "Coming soon" so learners know what is
 * planned. Admin screens are deliberately not taught (decision 2026-12-10).
 */
export const PLANNED_LESSONS: PlannedLesson[] = [
  { id: "srf-job-completion", module: "contract_management", phase: 2, title: { en: "SRF job completion, MCS and timesheets", ms: "Penyiapan kerja SRF, MCS dan timesheet" } },
  { id: "srf-invoice-payment", module: "contract_management", phase: 2, title: { en: "Invoice, submission and payment", ms: "Invois, penyerahan dan bayaran" } },
  { id: "quotations", module: "contract_management", phase: 2, title: { en: "Quotations and running numbers", ms: "Sebut harga dan nombor larian" } },
  { id: "contract-workspace-tabs", module: "contract_management", phase: 2, title: { en: "Manpower planner, Schedule of Rate and accrual", ms: "Perancang tenaga kerja, Schedule of Rate dan akruan" } },
  { id: "weekly-progress", module: "contract_management", phase: 2, title: { en: "Weekly progress and alignment meeting", ms: "Kemajuan mingguan dan mesyuarat penjajaran" } },
  { id: "dashboard-board", module: "contract_management", phase: 2, title: { en: "Dashboard, workflow board and performance", ms: "Papan pemuka, papan aliran kerja dan prestasi" } },
  { id: "hr-admin", module: "hr_administration", phase: 3, title: { en: "Manpower database, offer letters and payroll", ms: "Pangkalan data tenaga kerja, surat tawaran dan gaji" } },
  { id: "oebt", module: "oebt", phase: 3, title: { en: "Improvement plans, CAPA, workload and client feedback", ms: "Pelan penambahbaikan, CAPA, beban kerja dan maklum balas pelanggan" } },
  { id: "operation-report", module: "operation_report", phase: 3, title: { en: "Departmental report", ms: "Laporan jabatan" } },
  { id: "facility", module: "facility_management", phase: 3, title: { en: "Bookings, e-forms and requests", ms: "Tempahan, e-borang dan permohonan" } },
  { id: "system", module: "system", phase: 4, title: { en: "Activity log and company register", ms: "Log aktiviti dan daftar syarikat" } },
];

export function findLesson(id: string): Lesson | undefined {
  return LESSONS.find((l) => l.id === id);
}
