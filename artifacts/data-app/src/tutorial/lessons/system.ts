import type { Lesson } from "../types";
import { goStep, norm, readStep, rules, t } from "./helpers";

const OLD_COMPANY = 900303;

/** System: reading the Activity Log, and keeping the Company Register right. */
export const systemLesson: Lesson = {
  id: "system",
  module: "system",
  title: t("Activity log and company register", "Log aktiviti dan daftar syarikat"),
  summary: t(
    "Trace who changed a contract or SRF, register a company and retire one that is no longer used.",
    "Jejak siapa yang mengubah kontrak atau SRF, daftar syarikat dan bersarakan syarikat yang tidak digunakan lagi.",
  ),
  minutes: 5,
  startPath: "/",
  steps: [
    readStep(
      "intro",
      t("The System module", "Modul System"),
      t(
        "System holds two shared tools. The Activity Log is the running history of every contract and SRF change. The Company Register is the list of the group's companies that other forms (recruitment, offer letters, contracts) pick from.",
        "System memegang dua alat yang dikongsi. Log Aktiviti ialah sejarah berterusan setiap perubahan kontrak dan SRF. Daftar Syarikat ialah senarai syarikat kumpulan yang dipilih oleh borang lain (pengambilan, surat tawaran, kontrak).",
      ),
    ),
    goStep(
      "open-activity",
      t("Open the Activity Log", "Buka Log Aktiviti"),
      t(
        "In the sidebar, open System and click Activity Log.",
        "Di bar sisi, buka System dan klik Activity Log.",
      ),
      /^\/activity$/,
      {
        target: ['[data-tour="nav:/activity"]', '[data-tour="nav-group:System"]'],
        hint: t("System is near the bottom of the sidebar.", "System berada di bahagian bawah bar sisi."),
      },
    ),
    goStep(
      "open-entry",
      t("Trace a change", "Jejak perubahan"),
      t(
        "Entries are grouped by day, newest first. Someone recently sent the quotation for SRF-DEMO-002. Click that entry to open the SRF it is about.",
        "Entri dikumpulkan mengikut hari, yang terbaru dahulu. Seseorang baru menghantar sebut harga untuk SRF-DEMO-002. Klik entri itu untuk membuka SRF berkenaan.",
      ),
      /^\/contracts\/900102\/edit$/,
      {
        page: "/activity",
        target: { selector: "a", text: "SRF-DEMO-002" },
        hint: t("It is the top entry, marked Updated.", "Ia entri paling atas, bertanda Updated."),
        answer: t(
          "Click the entry that reads \"SRF SRF-DEMO-002 updated: quotation Q-DEMO-002 sent to the client\".",
          "Klik entri \"SRF SRF-DEMO-002 updated: quotation Q-DEMO-002 sent to the client\".",
        ),
      },
    ),
    goStep(
      "open-companies",
      t("Open the Company Register", "Buka Daftar Syarikat"),
      t(
        "Every save you make on a contract or SRF adds a line to that log, with your name. Now open System, Company Register.",
        "Setiap simpanan yang anda buat pada kontrak atau SRF menambah satu baris pada log itu, dengan nama anda. Sekarang buka System, Company Register.",
      ),
      /^\/system\/companies$/,
      { target: ['[data-tour="nav:/system/companies"]', '[data-tour="nav-group:System"]'] },
    ),
    {
      id: "register-company",
      title: t("Register a company", "Daftar syarikat"),
      body: t(
        "Click Register Company and enter Registered Name Demo Tutorial Engineering Sdn Bhd and Short Code DTE. Registration No. is optional. Click Register.",
        "Klik Register Company dan masukkan Registered Name Demo Tutorial Engineering Sdn Bhd dan Short Code DTE. Registration No. adalah pilihan. Klik Register.",
      ),
      page: "/system/companies",
      target: { selector: "button", text: "Register Company" },
      hint: t(
        "The registered name must be the full legal name, exactly as on the SSM certificate, because forms print it.",
        "Nama berdaftar mesti nama sah penuh, sama seperti pada sijil SSM, kerana borang mencetaknya.",
      ),
      answer: t(
        "Registered Name: Demo Tutorial Engineering Sdn Bhd. Short Code: DTE.",
        "Registered Name: Demo Tutorial Engineering Sdn Bhd. Short Code: DTE.",
      ),
      check: {
        kind: "request",
        method: "POST",
        path: /^\/api\/companies$/,
        validate: ({ body }) =>
          rules(
            [norm(body?.name) === "DEMO TUTORIAL ENGINEERING SDN BHD", t("Registered Name should be Demo Tutorial Engineering Sdn Bhd.", "Registered Name sepatutnya Demo Tutorial Engineering Sdn Bhd.")],
            [norm(body?.code) === "DTE", t("Short Code should be DTE.", "Short Code sepatutnya DTE.")],
          ),
      },
    },
    {
      id: "retire-company",
      title: t("Retire, do not delete", "Bersarakan, jangan padam"),
      body: t(
        "Demo Old Trading Sdn Bhd has closed. Retire it with the curved arrow on its row and confirm. A retired company stays on old records but is no longer offered on new ones. Deleting would break the old records that name it.",
        "Demo Old Trading Sdn Bhd telah ditutup. Bersarakannya dengan anak panah melengkung pada barisnya dan sahkan. Syarikat yang bersara kekal pada rekod lama tetapi tidak lagi ditawarkan pada rekod baharu. Memadam akan merosakkan rekod lama yang menamakannya.",
      ),
      page: "/system/companies",
      target: { selector: "tr", text: "Demo Old Trading", then: 'button[title^="Retire"]' },
      hint: t(
        "The Retire button is the second icon at the end of the row, between Edit (pencil) and Delete (bin).",
        "Butang Retire ialah ikon kedua di hujung baris, antara Edit (pensel) dan Delete (tong sampah).",
      ),
      check: {
        kind: "request",
        method: "PATCH",
        path: /^\/api\/companies\/\d+$/,
        validate: ({ path, body }) =>
          rules(
            [path.endsWith(`/${OLD_COMPANY}`), t("Retire Demo Old Trading Sdn Bhd, not another company.", "Bersarakan Demo Old Trading Sdn Bhd, bukan syarikat lain.")],
            [Number(body?.active) === 0, t("Use Retire, not Edit.", "Gunakan Retire, bukan Edit.")],
          ),
      },
    },
    readStep(
      "wrap-up",
      t("System done", "System selesai"),
      t(
        "The register now shows Demo Old Trading as Retired. You can reinstate it any time with the same button. You know where to trace a change and how to keep the company list clean.",
        "Daftar kini menunjukkan Demo Old Trading sebagai Retired. Anda boleh mengembalikannya bila-bila masa dengan butang yang sama. Anda tahu di mana untuk menjejak perubahan dan cara memastikan senarai syarikat kemas.",
      ),
    ),
  ],
};
