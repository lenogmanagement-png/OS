import type { Lesson } from "../types";
import { goStep, norm, readStep, rules, t, tabSelected } from "./helpers";

const nav = (href: string) => [`[data-tour="nav:${href}"]`, '[data-tour="nav-group:HR Contract Administration"]'];

/** HR Contract Administration: the worker database, recruitment pipeline, offer letters and payroll. */
export const hrAdminLesson: Lesson = {
  id: "hr-admin",
  module: "hr_administration",
  title: t("Manpower database, recruitment, offer letters and payroll", "Pangkalan data tenaga kerja, pengambilan, surat tawaran dan gaji"),
  summary: t(
    "Follow up expiring contracts, move a candidate through recruitment, and find offer letters and the payroll summary.",
    "Susuli kontrak yang hampir tamat, gerakkan calon melalui pengambilan, dan cari surat tawaran serta ringkasan gaji.",
  ),
  minutes: 8,
  startPath: "/",
  steps: [
    readStep(
      "intro",
      t("HR Contract Administration", "HR Contract Administration"),
      t(
        "This module looks after the people placed on contracts: who is working where and until when, who is being recruited, their offer letters, and what they are paid each month.",
        "Modul ini menjaga orang yang ditempatkan pada kontrak: siapa bekerja di mana dan sehingga bila, siapa sedang diambil, surat tawaran mereka, dan berapa mereka dibayar setiap bulan.",
      ),
    ),
    goStep(
      "open-database",
      t("Open the manpower database", "Buka pangkalan data tenaga kerja"),
      t(
        "In the sidebar, open HR Contract Administration and click Overall Manpower Database. It lists every worker on every active contract.",
        "Di bar sisi, buka HR Contract Administration dan klik Overall Manpower Database. Ia menyenaraikan setiap pekerja pada setiap kontrak aktif.",
      ),
      /^\/admin\/manpower-database$/,
      { target: nav("/admin/manpower-database") },
    ),
    {
      id: "expiring-tab",
      title: t("Who is expiring?", "Siapa hampir tamat?"),
      body: t(
        "Click the Expiring Soon tab. It shows workers whose employment contract ends soon, so renewals are not missed.",
        "Klik tab Expiring Soon. Ia menunjukkan pekerja yang kontrak pekerjaannya akan tamat tidak lama lagi, supaya pembaharuan tidak terlepas.",
      ),
      page: "/admin/manpower-database",
      target: { selector: '[role="tab"]', text: "Expiring Soon" },
      check: { kind: "dom", test: () => tabSelected("Expiring Soon") },
    },
    {
      id: "remark",
      title: t("Record the follow up", "Rekod susulan"),
      body: t(
        "Demo Suresh Pillai's contract ends in a few weeks and a renewal offer has gone out. In his Remark cell type: Renewal offer sent. Click outside the cell to save. Your name and the date are stored with it.",
        "Kontrak Demo Suresh Pillai tamat dalam beberapa minggu dan tawaran pembaharuan telah dihantar. Dalam sel Remark beliau taip: Renewal offer sent. Klik di luar sel untuk simpan. Nama anda dan tarikh disimpan bersamanya.",
      ),
      page: "/admin/manpower-database",
      target: { selector: "tr", text: "Demo Suresh Pillai", then: "textarea, input" },
      check: {
        kind: "request",
        method: "PUT",
        path: /^\/api\/hr\/manpower-database\/\d+\/remark$/,
        validate: ({ path, body }) =>
          rules(
            [path.includes("/900953/"), t("Write the remark on Demo Suresh Pillai's row.", "Tulis catatan pada baris Demo Suresh Pillai.")],
            [norm(body?.remark).includes("RENEWAL"), t("The remark should say the renewal offer was sent.", "Catatan sepatutnya menyatakan tawaran pembaharuan telah dihantar.")],
          ),
      },
    },
    goStep(
      "open-potential",
      t("Open Potential Manpower", "Buka Potential Manpower"),
      t(
        "The client needs another rigger on CTR-DEMO-0001. Open HR Contract Administration, Potential Manpower: the recruitment pipeline.",
        "Pelanggan memerlukan seorang lagi rigger di CTR-DEMO-0001. Buka HR Contract Administration, Potential Manpower: saluran pengambilan.",
      ),
      /^\/admin\/potential-manpower$/,
      { target: nav("/admin/potential-manpower") },
    ),
    {
      id: "add-candidate",
      title: t("Add the candidate", "Tambah calon"),
      body: t(
        "Click Add candidate. Name: Demo Hafiz Rahim. Position: Rigger. Basic Salary: 3,100.00. Contract: DEMO Plant maintenance manpower supply, which is CTR-DEMO-0001. Then click Add candidate.",
        "Klik Add candidate. Name: Demo Hafiz Rahim. Position: Rigger. Basic Salary: 3,100.00. Contract: DEMO Plant maintenance manpower supply, iaitu CTR-DEMO-0001. Kemudian klik Add candidate.",
      ),
      page: "/admin/potential-manpower",
      target: { selector: "button", text: "Add candidate" },
      answer: t(
        "Name: Demo Hafiz Rahim. Position: Rigger. Basic Salary (RM): 3100. Contract: DEMO Plant maintenance manpower supply.",
        "Name: Demo Hafiz Rahim. Position: Rigger. Basic Salary (RM): 3100. Contract: DEMO Plant maintenance manpower supply.",
      ),
      check: {
        kind: "request",
        method: "POST",
        path: /^\/api\/hr\/potential-manpower$/,
        validate: ({ body }) =>
          rules(
            [norm(body?.name) === "DEMO HAFIZ RAHIM", t("Name should be Demo Hafiz Rahim.", "Name sepatutnya Demo Hafiz Rahim.")],
            [norm(body?.position) === "RIGGER", t("Position should be Rigger.", "Position sepatutnya Rigger.")],
            [Number(String(body?.salary ?? "").replace(/,/g, "")) === 3100, t("Basic Salary should be 3,100.00.", "Basic Salary sepatutnya 3,100.00.")],
            [Number(body?.contractId) === 900001, t("Contract should be DEMO Plant maintenance manpower supply (CTR-DEMO-0001).", "Contract sepatutnya DEMO Plant maintenance manpower supply (CTR-DEMO-0001).")],
          ),
      },
    },
    {
      id: "client-step",
      title: t("Move the candidate on", "Gerakkan calon ke hadapan"),
      body: t(
        "Each column is a recruitment step. You have sent his CV to the client: on Demo Hafiz Rahim's row set Confirmation from Client (scroll the table right) to Submitted to Client. The last step, Confirmation, set to Confirmed, adds him to the contract as a worker, so it is only done once he has signed.",
        "Setiap lajur ialah satu langkah pengambilan. Anda telah menghantar CV beliau kepada pelanggan: pada baris Demo Hafiz Rahim tetapkan Confirmation from Client (tatal jadual ke kanan) kepada Submitted to Client. Langkah terakhir, Confirmation, ditetapkan kepada Confirmed, menambah beliau ke kontrak sebagai pekerja, jadi ia hanya dibuat selepas beliau menandatangani.",
      ),
      page: "/admin/potential-manpower",
      target: { selector: "tr", text: "Demo Hafiz Rahim", then: 'select:has(option[value="Submitted to Client"])' },
      check: {
        kind: "request",
        method: "PATCH",
        path: /^\/api\/hr\/potential-manpower\/\d+$/,
        when: ({ body }) => !!body && "clientConfirmation" in body,
        validate: ({ path, body }) =>
          rules(
            [path.endsWith("/990981"), t("Update Demo Hafiz Rahim, the candidate you added.", "Kemas kini Demo Hafiz Rahim, calon yang anda tambah.")],
            [body?.clientConfirmation === "Submitted to Client", t("Set it to Submitted to Client: the client has not answered yet.", "Tetapkan kepada Submitted to Client: pelanggan belum menjawab.")],
          ),
      },
    },
    goStep(
      "open-offer-letters",
      t("Offer letters", "Surat tawaran"),
      t(
        "Open HR Contract Administration, Offer Letter Register. Letters are kept by type, each with its own running reference.",
        "Buka HR Contract Administration, Offer Letter Register. Surat disimpan mengikut jenis, setiap satu dengan rujukan larian tersendiri.",
      ),
      /^\/admin\/offer-letters$/,
      { target: nav("/admin/offer-letters") },
    ),
    goStep(
      "open-fixed",
      t("Fixed SOR letters", "Surat Fixed SOR"),
      t(
        "Click Fixed SOR to see the letters for workers on Fixed Schedule of Rate contracts. New Offer Letter there fills the reference number for you.",
        "Klik Fixed SOR untuk melihat surat bagi pekerja pada kontrak Fixed Schedule of Rate. New Offer Letter di situ mengisi nombor rujukan untuk anda.",
      ),
      /^\/admin\/offer-letters\/fixed$/,
      { page: "/admin/offer-letters", target: { selector: "a", text: "Fixed SOR" } },
    ),
    goStep(
      "open-payroll",
      t("Payroll Summary", "Payroll Summary"),
      t(
        "Last, open HR Contract Administration, Payroll Summary. Each month card shows how many workers are keyed in and the month's total cost; open a month to key or import its payroll.",
        "Akhir sekali, buka HR Contract Administration, Payroll Summary. Setiap kad bulan menunjukkan bilangan pekerja yang telah diisi dan jumlah kos bulan itu; buka satu bulan untuk mengisi atau mengimport gajinya.",
      ),
      /^\/admin\/payroll-summary$/,
      { target: nav("/admin/payroll-summary") },
    ),
    readStep(
      "wrap-up",
      t("HR administration done", "Pentadbiran HR selesai"),
      t(
        "You followed up an expiring worker, started a recruitment, and know where offer letters and payroll live.",
        "Anda telah menyusuli pekerja yang hampir tamat, memulakan pengambilan, dan tahu di mana surat tawaran dan gaji berada.",
      ),
    ),
  ],
};
