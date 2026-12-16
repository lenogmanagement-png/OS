import type { Lesson } from "../types";
import { goStep, norm, readStep, rules, t } from "./helpers";

const nav = (href: string, ...groups: string[]) => [
  `[data-tour="nav:${href}"]`,
  ...groups.map((g) => `[data-tour="nav-group:${g}"]`),
  '[data-tour="nav-group:OEBT"]',
];
const today = () => new Date().toISOString().slice(0, 10);

/** OEBT: improvement plans, CAPA, workload and client feedback. */
export const oebtLesson: Lesson = {
  id: "oebt",
  module: "oebt",
  title: t("Improvement plans, CAPA, workload and client feedback", "Pelan penambahbaikan, CAPA, beban kerja dan maklum balas pelanggan"),
  summary: t(
    "Register an improvement plan, read a CAPA, check the team's workload and log client feedback with an owner and a due date.",
    "Daftar pelan penambahbaikan, baca CAPA, semak beban kerja pasukan dan rekod maklum balas pelanggan dengan pemilik dan tarikh akhir.",
  ),
  minutes: 8,
  startPath: "/",
  steps: [
    readStep(
      "intro",
      t("Operational Excellence and Business Transformation", "Operational Excellence and Business Transformation"),
      t(
        "OEBT tracks how the department gets better: improvement plans with progress, CAPA reports when something goes wrong, the team's daily workload, and what clients say about the service.",
        "OEBT menjejak bagaimana jabatan menjadi lebih baik: pelan penambahbaikan dengan kemajuan, laporan CAPA apabila berlaku kesilapan, beban kerja harian pasukan, dan apa kata pelanggan tentang perkhidmatan.",
      ),
    ),
    goStep(
      "open-improvement",
      t("Open the improvement plans", "Buka pelan penambahbaikan"),
      t("In the sidebar, open OEBT and click Process Improvement Action Plan.", "Di bar sisi, buka OEBT dan klik Process Improvement Action Plan."),
      /^\/oebt\/improvement-plans$/,
      { target: nav("/oebt/improvement-plans") },
    ),
    {
      id: "add-plan",
      title: t("Register an action plan", "Daftar pelan tindakan"),
      body: t(
        "Timesheets reach the office late. Click New action plan. Department: Operation. Name of Process: Timesheet collection. Specific Process: collecting crew timesheets from site. Recommendation: photograph timesheets daily and upload them the same day. Start date today, Target completion at least a month later. Click Register action plan.",
        "Timesheet lambat sampai ke pejabat. Klik New action plan. Department: Operation. Name of Process: Timesheet collection. Specific Process: mengumpul timesheet krew dari tapak. Recommendation: ambil gambar timesheet setiap hari dan muat naik pada hari yang sama. Start date hari ini, Target completion sekurang-kurangnya sebulan kemudian. Klik Register action plan.",
      ),
      page: "/oebt/improvement-plans",
      target: { selector: "button", text: "New action plan" },
      hint: t(
        "A plan with no target date cannot be tracked against the S-curve, so both dates are required.",
        "Pelan tanpa tarikh sasaran tidak boleh dijejak pada lengkung S, jadi kedua-dua tarikh diperlukan.",
      ),
      check: {
        kind: "request",
        method: "POST",
        path: /^\/api\/oebt\/improvement-plans$/,
        validate: ({ body }) =>
          rules(
            [body?.department === "Operation", t("Department should be Operation.", "Department sepatutnya Operation.")],
            [norm(body?.processName) === "TIMESHEET COLLECTION", t("Name of Process should be Timesheet collection.", "Name of Process sepatutnya Timesheet collection.")],
            [!!String(body?.recommendation ?? "").trim(), t("Write the recommendation.", "Tulis cadangan.")],
            [String(body?.startDate ?? "") === today(), t("Start date should be today.", "Start date sepatutnya hari ini.")],
            [String(body?.targetDate ?? "") >= new Date(Date.now() + 28 * 864e5).toISOString().slice(0, 10), t("Target completion should be at least a month after today.", "Target completion sepatutnya sekurang-kurangnya sebulan selepas hari ini.")],
          ),
      },
    },
    goStep(
      "open-capa",
      t("CAPA", "CAPA"),
      t(
        "Your plan now shows 0% with its planned curve. Next, open OEBT, CAPA. A CAPA records a nonconformity, its root cause, and the corrective and preventive actions, until it is closed.",
        "Pelan anda kini menunjukkan 0% dengan lengkung rancangannya. Seterusnya, buka OEBT, CAPA. CAPA merekod ketidakakuran, punca akarnya, serta tindakan pembetulan dan pencegahan, sehingga ia ditutup.",
      ),
      /^\/oebt\/capa$/,
      { target: nav("/oebt/capa") },
    ),
    goStep(
      "open-workload",
      t("Workload Dashboard", "Workload Dashboard"),
      t(
        "CAPA 002 is still open, so someone owns it. Now open OEBT, Workload Tracker, Workload Dashboard. It compares each person's planned hours with their capacity, so overloaded people stand out.",
        "CAPA 002 masih terbuka, jadi ada pemiliknya. Sekarang buka OEBT, Workload Tracker, Workload Dashboard. Ia membandingkan jam yang dirancang setiap orang dengan kapasiti mereka, supaya orang yang terbeban menonjol.",
      ),
      /^\/oebt\/workload\/dashboard$/,
      { target: nav("/oebt/workload/dashboard", "Workload Tracker") },
    ),
    goStep(
      "open-feedback",
      t("Client feedback", "Maklum balas pelanggan"),
      t(
        "Open OEBT, Client Feedback Action Tracker, Manpower Supply Services.",
        "Buka OEBT, Client Feedback Action Tracker, Manpower Supply Services.",
      ),
      /^\/oebt\/client-feedback\/manpower-supply$/,
      { target: nav("/oebt/client-feedback/manpower-supply", "Client Feedback Action Tracker") },
    ),
    {
      id: "add-feedback",
      title: t("Log what the client said", "Rekod kata pelanggan"),
      body: t(
        "At today's meeting the client asked for a weekly manpower headcount report. Click New Feedback. Date Recorded: today. Owner: Demo Daniel. Due Date: from today onwards. Client's Feedback: weekly manpower headcount report requested. Status: Open. Net Promoter Score: 7. Click Record feedback.",
        "Dalam mesyuarat hari ini pelanggan meminta laporan bilangan tenaga kerja mingguan. Klik New Feedback. Date Recorded: hari ini. Owner: Demo Daniel. Due Date: dari hari ini dan seterusnya. Client's Feedback: laporan bilangan tenaga kerja mingguan diminta. Status: Open. Net Promoter Score: 7. Klik Record feedback.",
      ),
      page: "/oebt/client-feedback/manpower-supply",
      target: { selector: "button", text: "New Feedback" },
      answer: t(
        "Date Recorded: today. Owner: Demo Daniel. Due Date: today or later. Client's Feedback: weekly manpower headcount report requested. Status: Open. NPS: 7.",
        "Date Recorded: hari ini. Owner: Demo Daniel. Due Date: hari ini atau kemudian. Client's Feedback: laporan bilangan tenaga kerja mingguan diminta. Status: Open. NPS: 7.",
      ),
      check: {
        kind: "request",
        method: "POST",
        path: /^\/api\/oebt\/client-feedback$/,
        validate: ({ body }) =>
          rules(
            [body?.serviceType === "manpower_supply", t("Record it under Manpower Supply Services.", "Rekod di bawah Manpower Supply Services.")],
            [String(body?.dateRecorded ?? "") === today(), t("Date Recorded should be today.", "Date Recorded sepatutnya hari ini.")],
            [norm(body?.owner).includes("DANIEL"), t("Owner should be Demo Daniel: every action needs an owner.", "Owner sepatutnya Demo Daniel: setiap tindakan perlu pemilik.")],
            [String(body?.dueDate ?? "") >= today(), t("Due Date should be today or later.", "Due Date sepatutnya hari ini atau kemudian.")],
            [norm(body?.feedback).includes("HEADCOUNT") || norm(body?.feedback).includes("BILANGAN"), t("Write down what the client asked for: a weekly headcount report.", "Tulis apa yang diminta pelanggan: laporan bilangan mingguan.")],
            [body?.status === "Open", t("Status should be Open.", "Status sepatutnya Open.")],
            [Number(body?.npsScore) === 7, t("Net Promoter Score should be 7.", "Net Promoter Score sepatutnya 7.")],
          ),
      },
    },
    readStep(
      "wrap-up",
      t("OEBT done", "OEBT selesai"),
      t(
        "The feedback is on the tracker with its owner, and turns red if the due date passes while it is still open.",
        "Maklum balas itu kini dalam penjejak bersama pemiliknya, dan menjadi merah jika tarikh akhir berlalu sementara ia masih terbuka.",
      ),
    ),
  ],
};
