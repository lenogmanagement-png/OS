import type { Lesson } from "../types";
import { norm, onSrf, readStep, rules, t } from "./helpers";

const SRF = 900201;

/** Stage 4: telling ODOS the job is done. */
export const srfJobCompletionLesson: Lesson = {
  id: "srf-job-completion",
  module: "contract_management",
  title: t("SRF job completion", "Penyiapan kerja SRF"),
  summary: t(
    "Close out the work on an SRF at Stage 4: job completed, timesheets received and the client's CWC, and how the MCS fits in.",
    "Tutup kerja pada SRF di Peringkat 4: kerja siap, timesheet diterima dan CWC pelanggan, serta peranan MCS.",
  ),
  minutes: 6,
  startPath: "/contracts",
  steps: [
    readStep(
      "intro",
      t("Stage 4, Job Completion Documentation", "Peringkat 4, Job Completion Documentation"),
      t(
        "When the work ends, the SRF needs proof before it can be invoiced. Daily and monthly manpower SRFs use the Manpower Control Sheet (MCS), built from the workers' timesheets. Support Services SRFs use a job completion claim and the client's Certificate of Work Completion (CWC). You will complete Stage 4 on a Support Services SRF.",
        "Apabila kerja tamat, SRF memerlukan bukti sebelum boleh diinvois. SRF tenaga kerja harian dan bulanan menggunakan Manpower Control Sheet (MCS), dibina daripada timesheet pekerja. SRF Support Services menggunakan tuntutan penyiapan kerja dan Certificate of Work Completion (CWC) pelanggan. Anda akan menyiapkan Peringkat 4 pada SRF Support Services.",
      ),
    ),
    {
      id: "open-srf",
      title: t("Open SRF-DEMO-101", "Buka SRF-DEMO-101"),
      body: t(
        "The scaffolding erection on SRF-DEMO-101 finished on 30 November. In Contract Record, open CTR-DEMO-0002, then click SRF-DEMO-101 in its SRF List.",
        "Kerja pemasangan perancah pada SRF-DEMO-101 tamat pada 30 November. Dalam Contract Record, buka CTR-DEMO-0002, kemudian klik SRF-DEMO-101 dalam SRF List.",
      ),
      page: "/contracts/900002",
      target: [{ selector: "a, button, td, span", text: "SRF-DEMO-101" }, { selector: "a, td, span", text: "CTR-DEMO-0002" }],
      hint: t(
        "You can also press Ctrl K and type SRF-DEMO-101.",
        "Anda juga boleh tekan Ctrl K dan taip SRF-DEMO-101.",
      ),
      check: { kind: "dom", test: () => onSrf(SRF) },
    },
    {
      id: "complete-stage-4",
      title: t("Record the completion", "Rekod penyiapan"),
      body: t(
        "ODOS opened it at Stage 4. Set Job Completed to Yes, TS From Worker (Date) to the day the timesheets reached the office (3 December), and CWC Approval to Yes, since the client has signed the CWC. Then click Save All.",
        "ODOS membukanya di Peringkat 4. Tetapkan Job Completed kepada Yes, TS From Worker (Date) kepada tarikh timesheet sampai ke pejabat (3 Disember), dan CWC Approval kepada Yes, kerana pelanggan telah menandatangani CWC. Kemudian klik Save All.",
      ),
      target: { selector: "button", text: "Select Job Completed" },
      hint: t(
        "A dashboard counts the SRF as on-going until Job Completed is Yes, however long ago the work ended.",
        "Papan pemuka mengira SRF sebagai on-going sehingga Job Completed ialah Yes, walau berapa lama kerja sudah tamat.",
      ),
      answer: t(
        "Job Completed: Yes. TS From Worker (Date): 3 December of this year. CWC Approval: Yes.",
        "Job Completed: Yes. TS From Worker (Date): 3 Disember tahun ini. CWC Approval: Yes.",
      ),
      check: {
        kind: "request",
        method: "PATCH",
        path: new RegExp(`^/api/contracts/${SRF}$`),
        validate: ({ body }) =>
          rules(
            [norm(body?.jobCompleted) === "YES", t("Job Completed should be Yes.", "Job Completed sepatutnya Yes.")],
            [String(body?.tsFromWorker ?? "").slice(5, 10) === "12-03", t("TS From Worker should be 3 December.", "TS From Worker sepatutnya 3 Disember.")],
            [norm(body?.cwcApproval) === "YES", t("CWC Approval should be Yes: the client signed the CWC.", "CWC Approval sepatutnya Yes: pelanggan telah menandatangani CWC.")],
          ),
      },
    },
    readStep(
      "claim",
      t("The job completion claim", "Tuntutan penyiapan kerja"),
      t(
        "Below the fields is the Job Completion Claim: Build from quotation fills it with the quoted manpower, and you adjust the quantities actually worked. An approver then approves it, which locks it, marks the MCS approved and moves the SRF to Pending Invoice. Approving is limited to contract approvers, so it is not part of this lesson.",
        "Di bawah medan ialah Job Completion Claim: Build from quotation mengisinya dengan tenaga kerja yang disebut harga, dan anda melaraskan kuantiti sebenar yang bekerja. Pelulus kemudian meluluskannya, yang menguncinya, menandakan MCS diluluskan dan menggerakkan SRF ke Pending Invoice. Kelulusan terhad kepada pelulus kontrak, jadi ia bukan sebahagian pelajaran ini.",
      ),
    ),
    readStep(
      "mcs",
      t("For daily and monthly manpower: the MCS", "Untuk tenaga kerja harian dan bulanan: MCS"),
      t(
        "On a Daily or Monthly Manpower SRF, Stage 4 shows the Manpower Control Sheet instead. Each month's sheet is filled from the verified timesheets, finalised, and approved; the approved sheet is the client claim. Overtime on the timesheets is picked up by the sheet on its own.",
        "Pada SRF Daily atau Monthly Manpower, Peringkat 4 menunjukkan Manpower Control Sheet. Helaian setiap bulan diisi daripada timesheet yang disahkan, dimuktamadkan dan diluluskan; helaian yang diluluskan ialah tuntutan kepada pelanggan. Kerja lebih masa pada timesheet diambil oleh helaian itu dengan sendirinya.",
      ),
    ),
    readStep(
      "wrap-up",
      t("Stage 4 recorded", "Peringkat 4 direkodkan"),
      t(
        "The job is recorded as complete and the dashboards stop counting SRF-DEMO-101 as on-going. Once the claim is approved, the SRF moves to Stage 5, Invoice Approval, which the next lesson covers.",
        "Kerja direkodkan sebagai siap dan papan pemuka berhenti mengira SRF-DEMO-101 sebagai on-going. Sebaik sahaja tuntutan diluluskan, SRF bergerak ke Peringkat 5, Invoice Approval, yang diliputi dalam pelajaran seterusnya.",
      ),
    ),
  ],
};
