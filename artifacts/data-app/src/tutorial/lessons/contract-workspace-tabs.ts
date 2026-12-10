import type { Lesson } from "../types";
import { goStep, norm, readStep, rules, t, tabSelected } from "./helpers";

const onContract = () => window.location.pathname === "/contracts/900001";
const onTab = (label: string) => () => onContract() && tabSelected(label);

/** Reading a contract's workspace: rates, workers, the planner and the accrual report. */
export const contractWorkspaceTabsLesson: Lesson = {
  id: "contract-workspace-tabs",
  module: "contract_management",
  title: t("Manpower, Schedule of Rate and accrual", "Tenaga kerja, Schedule of Rate dan akruan"),
  summary: t(
    "Find a contract's rates, its workers, who is planned on which SRF, and keep the accrual report's remarks current.",
    "Cari kadar kontrak, pekerjanya, siapa dirancang pada SRF mana, dan pastikan catatan laporan akruan terkini.",
  ),
  minutes: 7,
  startPath: "/contracts",
  steps: [
    readStep(
      "intro",
      t("A contract's workspace", "Ruang kerja kontrak"),
      t(
        "Opening a master contract shows its workspace: a row of tabs, each a different view of the same contract. Rates and workers are maintained by contract administrators; everyone else reads them. You will tour the tabs of CTR-DEMO-0001.",
        "Membuka kontrak induk memaparkan ruang kerjanya: satu baris tab, setiap satu pandangan berbeza bagi kontrak yang sama. Kadar dan pekerja diselenggara oleh pentadbir kontrak; orang lain membacanya. Anda akan melawat tab CTR-DEMO-0001.",
      ),
    ),
    goStep(
      "open-contract",
      t("Open CTR-DEMO-0001", "Buka CTR-DEMO-0001"),
      t("In Contract Record, click CTR-DEMO-0001.", "Dalam Contract Record, klik CTR-DEMO-0001."),
      /^\/contracts\/900001$/,
      {
        page: "/contracts",
        target: [{ selector: "a, td, span", text: "CTR-DEMO-0001" }, '[data-tour="nav:/contracts"]'],
      },
    ),
    {
      id: "sor-tab",
      title: t("Schedule of Rate", "Schedule of Rate"),
      body: t(
        "Click the Schedule of Rate tab. These are the rates agreed with the client: hourly, daily, monthly and overtime, each with the client's item code. Quotations and claims price against them.",
        "Klik tab Schedule of Rate. Ini kadar yang dipersetujui dengan pelanggan: sejam, harian, bulanan dan lebih masa, setiap satu dengan kod item pelanggan. Sebut harga dan tuntutan dikira berdasarkannya.",
      ),
      page: "/contracts/900001",
      target: { selector: '[role="tab"]', text: "Schedule of Rate" },
      check: { kind: "dom", test: onTab("Schedule of Rate") },
    },
    {
      id: "manpower-tab",
      title: t("Active Manpower", "Active Manpower"),
      body: t(
        "Click Active Manpower. Each worker placed on this contract is listed with their position, contract period, salary and the contract rate it is claimed at, so the margin on every worker is visible.",
        "Klik Active Manpower. Setiap pekerja yang ditempatkan pada kontrak ini disenaraikan dengan jawatan, tempoh kontrak, gaji dan kadar kontrak yang dituntut, jadi margin setiap pekerja kelihatan.",
      ),
      page: "/contracts/900001",
      target: { selector: '[role="tab"]', text: "Active Manpower" },
      check: { kind: "dom", test: onTab("Active Manpower") },
    },
    {
      id: "by-section",
      title: t("Manpower by section", "Tenaga kerja mengikut seksyen"),
      body: t(
        "Click Manpower by Section to see the same workers counted per section, Mechanical and Electrical here.",
        "Klik Manpower by Section untuk melihat pekerja yang sama dikira mengikut seksyen, Mechanical dan Electrical di sini.",
      ),
      page: "/contracts/900001",
      target: { selector: '[role="tab"]', text: "Manpower by Section" },
      check: { kind: "dom", test: onTab("Manpower by Section") },
    },
    {
      id: "planner-tab",
      title: t("Manpower Planner", "Manpower Planner"),
      body: t(
        "Click Manpower Planner. Each bar is an SRF across the month, from its start to its end date, with the workers planned on it. The Total Active row shows how many people are needed each day.",
        "Klik Manpower Planner. Setiap bar ialah SRF sepanjang bulan, dari tarikh mula hingga tamat, dengan pekerja yang dirancang padanya. Baris Total Active menunjukkan bilangan orang yang diperlukan setiap hari.",
      ),
      page: "/contracts/900001",
      target: { selector: '[role="tab"]', text: "Manpower Planner" },
      check: { kind: "dom", test: onTab("Manpower Planner") },
    },
    {
      id: "accrual-tab",
      title: t("Accrual", "Akruan"),
      body: t(
        "Click Accrual. It lists every SRF not yet paid, for month end accrual. Every column comes from the SRF itself; only Remark is typed here.",
        "Klik Accrual. Ia menyenaraikan setiap SRF yang belum dibayar, untuk akruan hujung bulan. Setiap lajur datang daripada SRF itu sendiri; hanya Remark ditaip di sini.",
      ),
      page: "/contracts/900001",
      target: { selector: '[role="tab"]', text: "Accrual" },
      check: { kind: "dom", test: onTab("Accrual") },
    },
    {
      id: "accrual-remark",
      title: t("Explain an open item", "Terangkan item terbuka"),
      body: t(
        "Finance will ask why SRF-DEMO-002 has no PO. In its Remark cell type: PO expected from client next week. Then click outside the cell to save.",
        "Kewangan akan bertanya mengapa SRF-DEMO-002 tiada PO. Dalam sel Remark baris itu taip: PO expected from client next week. Kemudian klik di luar sel untuk simpan.",
      ),
      page: "/contracts/900001",
      target: { selector: "tr", text: "SRF-DEMO-002", then: 'input[placeholder="—"]' },
      check: {
        kind: "request",
        method: "PATCH",
        path: /^\/api\/contracts\/\d+$/,
        when: ({ body }) => !!body && "accrualRemark" in body,
        validate: ({ path, body }) =>
          rules(
            [path.endsWith("/900102"), t("Write the remark on SRF-DEMO-002's row.", "Tulis catatan pada baris SRF-DEMO-002.")],
            [norm(body?.accrualRemark).includes("PO"), t("Say what is outstanding: the PO.", "Nyatakan apa yang tertunggak: PO.")],
          ),
      },
    },
    readStep(
      "wrap-up",
      t("Workspace tour done", "Lawatan ruang kerja selesai"),
      t(
        "You know where a contract's rates, workers, plan and accruals live. Manpower Utilisation and Internal Analysis, the last two tabs, track hours worked against the plan and the contract's own cost and margin.",
        "Anda tahu di mana kadar, pekerja, rancangan dan akruan kontrak berada. Manpower Utilisation dan Internal Analysis, dua tab terakhir, menjejak jam bekerja berbanding rancangan serta kos dan margin kontrak itu sendiri.",
      ),
    ),
  ],
};
