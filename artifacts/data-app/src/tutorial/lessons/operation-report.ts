import type { Lesson } from "../types";
import { goStep, readStep, t } from "./helpers";

/** Operation Report: reading the Departmental OKR Report. */
export const operationReportLesson: Lesson = {
  id: "operation-report",
  module: "operation_report",
  title: t("Departmental report", "Laporan jabatan"),
  summary: t(
    "Read the Departmental OKR Report: which department is behind, and which key result is the reason.",
    "Baca Laporan OKR Jabatan: jabatan mana yang ketinggalan, dan keputusan utama mana yang menjadi puncanya.",
  ),
  minutes: 3,
  startPath: "/",
  steps: [
    readStep(
      "intro",
      t("The Departmental Report", "Laporan Jabatan"),
      t(
        "The Departmental Report shows each department's objectives and key results (OKRs) against this quarter's target. It is read only: the figures come from the departments' own updates. In this lesson the report holds invented sample figures.",
        "Laporan Jabatan menunjukkan objektif dan keputusan utama (OKR) setiap jabatan berbanding sasaran suku tahun ini. Ia baca sahaja: angka datang daripada kemas kini jabatan sendiri. Dalam pelajaran ini laporan memegang angka contoh rekaan.",
      ),
    ),
    goStep(
      "open-report",
      t("Open the report", "Buka laporan"),
      t("In the sidebar, open Operation Report and click Departmental Report.", "Di bar sisi, buka Operation Report dan klik Departmental Report."),
      /^\/operation-report$/,
      { target: ['[data-tour="nav:/operation-report"]', '[data-tour="nav-group:Operation Report"]'] },
    ),
    {
      id: "behind",
      title: t("Who is behind?", "Siapa yang ketinggalan?"),
      body: t(
        "The Executive Summary compares each department's progress with the target. Which department is furthest behind?",
        "Executive Summary membandingkan kemajuan setiap jabatan dengan sasaran. Jabatan mana yang paling ketinggalan?",
      ),
      hint: t("Look for the Behind tag, then compare Progress with Target.", "Cari tag Behind, kemudian bandingkan Progress dengan Target."),
      answer: t("Operation Department: 58% against a 75% target.", "Operation Department: 58% berbanding sasaran 75%."),
      check: {
        kind: "choice",
        options: [t("HR Department", "HR Department"), t("Operation Department", "Operation Department"), t("Digitalisation", "Digitalisation")],
        correct: 1,
        why: t("That department is at or near its target. Find the one tagged Behind.", "Jabatan itu berada pada atau hampir dengan sasarannya. Cari yang bertanda Behind."),
      },
    },
    {
      id: "why-behind",
      title: t("Find the reason", "Cari puncanya"),
      body: t(
        "In the report's side menu, click Operation Department. Which key result is furthest from its target?",
        "Dalam menu sisi laporan, klik Operation Department. Keputusan utama mana yang paling jauh daripada sasarannya?",
      ),
      answer: t(
        "Submit service confirmations within 5 days of invoice: 52% against 75%.",
        "Submit service confirmations within 5 days of invoice: 52% berbanding 75%.",
      ),
      check: {
        kind: "choice",
        options: [
          t("Submit service confirmations within 5 days of invoice", "Submit service confirmations within 5 days of invoice"),
          t("Close SRFs within 30 days of job completion", "Close SRFs within 30 days of job completion"),
          t("Fill client manpower requests within 14 days", "Fill client manpower requests within 14 days"),
        ],
        correct: 0,
        why: t(
          "Open Operation Department in the report's own side menu and compare each key result's Progress with its Target.",
          "Buka Operation Department dalam menu sisi laporan dan bandingkan Progress setiap keputusan utama dengan Target.",
        ),
      },
    },
    readStep(
      "wrap-up",
      t("Report read", "Laporan dibaca"),
      t(
        "Late service confirmations hold the department back, and the SRF lessons show where SC dates are recorded. Print report at the top prints the report alone, without the ODOS menus.",
        "Pengesahan perkhidmatan yang lewat menahan jabatan, dan pelajaran SRF menunjukkan di mana tarikh SC direkodkan. Print report di bahagian atas mencetak laporan sahaja, tanpa menu ODOS.",
      ),
    ),
  ],
};
