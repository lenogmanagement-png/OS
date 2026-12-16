import type { Lesson } from "../types";
import { dialogText, goStep, readStep, t, tabSelected } from "./helpers";

/** Reading the numbers: the Commercial Summary Dashboard, the SRF board and Performance. */
export const dashboardBoardLesson: Lesson = {
  id: "dashboard-board",
  module: "contract_management",
  title: t("Dashboard, workflow board and performance", "Papan pemuka, papan aliran kerja dan prestasi"),
  summary: t(
    "Read the Commercial Summary, drill into a KPI, find an SRF on the workflow board and check performance.",
    "Baca Commercial Summary, terokai KPI, cari SRF di papan aliran kerja dan semak prestasi.",
  ),
  minutes: 6,
  startPath: "/",
  steps: [
    readStep(
      "intro",
      t("Where the numbers come from", "Dari mana angka datang"),
      t(
        "Nobody types numbers into the dashboards. They are worked out from the SRF stages you fill in, so a dashboard is only as right as the SRFs behind it. This lesson shows how to read them and how to find the SRFs behind any number.",
        "Tiada siapa menaip angka ke dalam papan pemuka. Ia dikira daripada peringkat SRF yang anda isi, jadi papan pemuka hanya setepat SRF di belakangnya. Pelajaran ini menunjukkan cara membacanya dan cara mencari SRF di sebalik mana-mana angka.",
      ),
    ),
    goStep(
      "open-dashboard",
      t("Open the Dashboard", "Buka Dashboard"),
      t("In the sidebar, open Contract Management and click Dashboard.", "Di bar sisi, buka Contract Management dan klik Dashboard."),
      /^\/dashboard$/,
      { target: ['[data-tour="nav:/dashboard"]', '[data-tour="nav-group:Contract Management"]'] },
    ),
    {
      id: "kpi-drill",
      title: t("Drill into a KPI card", "Terokai kad KPI"),
      body: t(
        "The cards along the top count SRFs at each point of the workflow. Click the On-Going Job card to see which SRFs it counts.",
        "Kad di bahagian atas mengira SRF pada setiap titik aliran kerja. Klik kad On-Going Job untuk melihat SRF yang dikiranya.",
      ),
      page: "/dashboard",
      target: { selector: "button", text: "On-Going Job" },
      hint: t("It is the third card in the row of counts.", "Ia kad ketiga dalam baris kiraan."),
      check: { kind: "dom", test: () => dialogText().includes("On-Going Job") && dialogText().includes("SRF-DEMO-002") },
    },
    readStep(
      "kpi-read",
      t("Every number has a list behind it", "Setiap angka ada senarai di belakangnya"),
      t(
        "On-going means the job has started and its job completion is not done yet. SRF-DEMO-101 is here even though its end date has passed: until someone completes Stage 4, the dashboard keeps counting it as on-going. Close this list when you have read it.",
        "On-going bermaksud kerja telah bermula dan penyiapan kerjanya belum selesai. SRF-DEMO-101 ada di sini walaupun tarikh tamatnya sudah lepas: selagi tiada siapa menyiapkan Peringkat 4, papan pemuka terus mengiranya sebagai on-going. Tutup senarai ini selepas membacanya.",
      ),
    ),
    {
      id: "cumulative-tab",
      title: t("Cumulative value", "Nilai kumulatif"),
      body: t(
        "Close the list, then click the Cumulative Value tab. Its S-curve shows PO value, closed SRFs, service confirmations and payments adding up month by month.",
        "Tutup senarai, kemudian klik tab Cumulative Value. Lengkung S menunjukkan nilai PO, SRF ditutup, pengesahan perkhidmatan dan bayaran yang bertambah setiap bulan.",
      ),
      page: "/dashboard",
      target: { selector: '[role="tab"]', text: "Cumulative Value" },
      check: { kind: "dom", test: () => tabSelected("Cumulative Value") },
    },
    goStep(
      "open-board",
      t("Open the Workflow Board", "Buka Workflow Board"),
      t(
        "In the sidebar, under Contract Management, open Others and click Workflow Board.",
        "Di bar sisi, di bawah Contract Management, buka Others dan klik Workflow Board.",
      ),
      /^\/board$/,
      { target: ['[data-tour="nav:/board"]', '[data-tour="nav-group:Others"]', '[data-tour="nav-group:Contract Management"]'] },
    ),
    goStep(
      "board-open-card",
      t("Each column is a stage", "Setiap lajur ialah peringkat"),
      t(
        "The board puts every SRF in the column of the stage it is waiting on. SRF-DEMO-003 has no quotation yet. Find its card and click it to open the SRF.",
        "Papan ini meletakkan setiap SRF dalam lajur peringkat yang sedang ditunggunya. SRF-DEMO-003 belum ada sebut harga. Cari kadnya dan klik untuk membuka SRF itu.",
      ),
      /^\/contracts\/900103(\/edit)?$/,
      {
        page: "/board",
        target: { selector: "a, [role='button'], button", text: "SRF-DEMO-003" },
        hint: t("Look in the Quotation column.", "Lihat dalam lajur Quotation."),
      },
    ),
    goStep(
      "open-performance",
      t("Open Performance", "Buka Performance"),
      t(
        "Now open Others, Performance in the sidebar.",
        "Sekarang buka Others, Performance di bar sisi.",
      ),
      /^\/performance$/,
      { target: ['[data-tour="nav:/performance"]', '[data-tour="nav-group:Others"]', '[data-tour="nav-group:Contract Management"]'] },
    ),
    {
      id: "monthly-tab",
      title: t("Month by month", "Bulan demi bulan"),
      body: t(
        "Performance compares PO value, invoices, cost and margin. Click the Monthly Breakdown tab to see them month by month.",
        "Performance membandingkan nilai PO, invois, kos dan margin. Klik tab Monthly Breakdown untuk melihatnya bulan demi bulan.",
      ),
      page: "/performance",
      target: { selector: '[role="tab"]', text: "Monthly Breakdown" },
      check: { kind: "dom", test: () => tabSelected("Monthly Breakdown") },
    },
    readStep(
      "wrap-up",
      t("Dashboards done", "Papan pemuka selesai"),
      t(
        "When a number looks wrong, click it, find the SRF behind it and fix that SRF's stage. The dashboards follow on their own.",
        "Apabila sesuatu angka kelihatan salah, klik padanya, cari SRF di belakangnya dan betulkan peringkat SRF itu. Papan pemuka akan mengikut dengan sendirinya.",
      ),
    ),
  ],
};
