import type { Lesson, Text } from "../types";
import { exists, queryParam } from "../dom";

const norm = (v: unknown) => String(v ?? "").trim().toUpperCase();
const DEMO_CONTRACT = 900001;
const DEMO_SRF_AT_PO = 900102;

function mistake(en: string, ms: string): Text {
  return { en, ms };
}

/**
 * Contract Record: a master contract, its SRFs, and moving an SRF through a
 * stage. The three saves in this lesson are checked against what the screen
 * actually sent to the (fake) server, field by field.
 */
export const contractRecordLesson: Lesson = {
  id: "contract-record",
  module: "contract_management",
  title: { en: "Contract Record and SRFs", ms: "Contract Record dan SRF" },
  summary: {
    en: "Register a contract, raise an SRF under it, and move an SRF to the next stage.",
    ms: "Daftar kontrak, buka SRF di bawahnya, dan gerakkan SRF ke peringkat seterusnya.",
  },
  minutes: 12,
  startPath: "/contracts",
  steps: [
    {
      id: "intro",
      title: { en: "Contracts and SRFs", ms: "Kontrak dan SRF" },
      body: {
        en: "A master contract is the agreement with the client (CTR number, client, payment term). Each job under it is an SRF, which moves through 6 required stages: New Request, Quotation, Purchase Order, Job Completion, Invoice Approval, and Submission & Payment. You will create one of each and move an SRF forward.",
        ms: "Kontrak induk ialah perjanjian dengan pelanggan (nombor CTR, pelanggan, terma bayaran). Setiap kerja di bawahnya ialah SRF, yang melalui 6 peringkat wajib: New Request, Quotation, Purchase Order, Job Completion, Invoice Approval, dan Submission & Payment. Anda akan mencipta satu daripada setiap satu dan menggerakkan SRF ke hadapan.",
      },
      check: { kind: "next" },
    },
    {
      id: "new-contract",
      title: { en: "Start a new contract", ms: "Mulakan kontrak baharu" },
      body: {
        en: "Click New Contract.",
        ms: "Klik New Contract.",
      },
      page: "/contracts",
      target: { selector: "button, a", text: "New Contract" },
      check: { kind: "route", path: /^\/contracts\/new$/ },
    },
    {
      id: "save-contract",
      title: { en: "Register the contract", ms: "Daftar kontrak" },
      body: {
        en: "Fill in: CTR Number CTR-TUT-0001, Contract Reference P1 TUT 001, Client Demo Client Sdn Bhd, and Payment Term 30 days (further down the form). Then click Save All.",
        ms: "Isikan: CTR Number CTR-TUT-0001, Contract Reference P1 TUT 001, Client Demo Client Sdn Bhd, dan Payment Term 30 hari (di bahagian bawah borang). Kemudian klik Save All.",
      },
      page: "/contracts/new",
      target: { selector: "button", text: "Save All" },
      hint: {
        en: "Payment Term is a dropdown next to Schedule of Rate Type. The server works out each SRF's expected payment date from it, so it must be right.",
        ms: "Payment Term ialah senarai pilihan di sebelah Schedule of Rate Type. Pelayan mengira tarikh jangkaan bayaran setiap SRF daripadanya, jadi ia mesti betul.",
      },
      answer: {
        en: "CTR Number: CTR-TUT-0001. Contract Reference: P1 TUT 001. Client: Demo Client Sdn Bhd. Payment Term (days): 30.",
        ms: "CTR Number: CTR-TUT-0001. Contract Reference: P1 TUT 001. Client: Demo Client Sdn Bhd. Payment Term (days): 30.",
      },
      check: {
        kind: "request",
        method: "POST",
        path: /^\/api\/contracts$/,
        validate: ({ body }) => {
          const b = body ?? {};
          const errors: Text[] = [];
          if (b.parentContractId != null)
            errors.push(mistake("This should be a master contract, not an SRF.", "Ini sepatutnya kontrak induk, bukan SRF."));
          if (norm(b.ctrNumber) !== "CTR-TUT-0001")
            errors.push(mistake("CTR Number should be CTR-TUT-0001.", "CTR Number sepatutnya CTR-TUT-0001."));
          if (norm(b.srfReference) !== "P1 TUT 001")
            errors.push(mistake("Contract Reference should be P1 TUT 001.", "Contract Reference sepatutnya P1 TUT 001."));
          if (norm(b.client) !== "DEMO CLIENT SDN BHD")
            errors.push(mistake("Client should be Demo Client Sdn Bhd.", "Client sepatutnya Demo Client Sdn Bhd."));
          if (Number(b.paymentTermDays) !== 30)
            errors.push(mistake("Payment Term should be 30 days.", "Payment Term sepatutnya 30 hari."));
          return errors;
        },
      },
    },
    {
      id: "open-demo-contract",
      title: { en: "Open an existing contract", ms: "Buka kontrak sedia ada" },
      body: {
        en: "Saved (in the tutorial only). Now go back to Contract Record using the sidebar and open CTR-DEMO-0001, a contract that already has SRFs.",
        ms: "Disimpan (dalam tutorial sahaja). Sekarang kembali ke Contract Record melalui bar sisi dan buka CTR-DEMO-0001, kontrak yang sudah mempunyai SRF.",
      },
      target: [
        { selector: "a, button, [role=row], tr, div", text: "CTR-DEMO-0001" },
        '[data-tour="nav:/contracts"]',
        '[data-tour="nav-group:Contract Management"]',
      ],
      page: "/contracts",
      check: { kind: "route", path: new RegExp(`^/contracts/${DEMO_CONTRACT}$`) },
      hint: {
        en: "In the list, click the card or row that says CTR-DEMO-0001, DEMO Plant maintenance manpower supply.",
        ms: "Dalam senarai, klik kad atau baris CTR-DEMO-0001, DEMO Plant maintenance manpower supply.",
      },
    },
    {
      id: "srf-tab",
      title: { en: "See its SRFs", ms: "Lihat SRF-nya" },
      body: {
        en: "Overview shows the money and SRF counts. Click the SRF List tab to see every SRF under this contract.",
        ms: "Overview menunjukkan jumlah wang dan bilangan SRF. Klik tab SRF List untuk melihat semua SRF di bawah kontrak ini.",
      },
      page: `/contracts/${DEMO_CONTRACT}`,
      target: { selector: '[role="tab"]', text: "SRF List" },
      check: {
        kind: "dom",
        test: () => exists({ selector: '[role="tab"][data-state="active"]', text: "SRF List" }),
      },
    },
    {
      id: "new-srf",
      title: { en: "Raise a new SRF", ms: "Buka SRF baharu" },
      body: {
        en: "Each row is one SRF; a red row is cancelled. Click New SRF.",
        ms: "Setiap baris ialah satu SRF; baris merah telah dibatalkan. Klik New SRF.",
      },
      page: `/contracts/${DEMO_CONTRACT}`,
      target: { selector: "button", text: "New SRF" },
      check: {
        kind: "dom",
        test: () => queryParam("srf") === "new" && exists('[aria-label="SRF record"]'),
      },
    },
    {
      id: "save-srf",
      title: { en: "Stage 1: New Request", ms: "Peringkat 1: New Request" },
      body: {
        en: "Fill in Stage 1: Description Tutorial pump overhaul, Type Daily Manpower, Sub-CTR Mechanical (this fills in the CTR Code), SRF Reference SRF-TUT-001, and a Date Start and Date End with the end after the start. Then click Save All.",
        ms: "Isikan Peringkat 1: Description Tutorial pump overhaul, Type Daily Manpower, Sub-CTR Mechanical (ini mengisi CTR Code), SRF Reference SRF-TUT-001, serta Date Start dan Date End dengan tarikh tamat selepas tarikh mula. Kemudian klik Save All.",
      },
      target: { selector: '[aria-label="SRF record"] button', text: "Save All" },
      hint: {
        en: "Date Start and Date End are further down Stage 1. If Save All does nothing, look for a red message under a field.",
        ms: "Date Start dan Date End berada di bahagian bawah Peringkat 1. Jika Save All tidak berfungsi, cari mesej merah di bawah medan.",
      },
      answer: {
        en: "Description: Tutorial pump overhaul. Type: Daily Manpower. Sub-CTR: Mechanical. SRF Reference: SRF-TUT-001. Date Start: any date. Date End: a later date.",
        ms: "Description: Tutorial pump overhaul. Type: Daily Manpower. Sub-CTR: Mechanical. SRF Reference: SRF-TUT-001. Date Start: sebarang tarikh. Date End: tarikh yang lebih lewat.",
      },
      check: {
        kind: "request",
        method: "POST",
        path: /^\/api\/contracts$/,
        validate: ({ body }) => {
          const b = body ?? {};
          const errors: Text[] = [];
          if (Number(b.parentContractId) !== DEMO_CONTRACT)
            errors.push(mistake("The SRF must be raised under CTR-DEMO-0001.", "SRF mesti dibuka di bawah CTR-DEMO-0001."));
          if (!norm(b.description).includes("PUMP OVERHAUL"))
            errors.push(mistake("Description should be Tutorial pump overhaul.", "Description sepatutnya Tutorial pump overhaul."));
          if (b.type !== "Daily Manpower")
            errors.push(mistake("Type should be Daily Manpower.", "Type sepatutnya Daily Manpower."));
          if (b.section !== "Mechanical")
            errors.push(mistake("Sub-CTR should be Mechanical.", "Sub-CTR sepatutnya Mechanical."));
          if (norm(b.srfReference) !== "SRF-TUT-001")
            errors.push(mistake("SRF Reference should be SRF-TUT-001.", "SRF Reference sepatutnya SRF-TUT-001."));
          return errors;
        },
        onPass: (_req, response, memory) => {
          memory.newSrfId = (response as { id?: number } | null)?.id;
        },
      },
    },
    {
      id: "open-srf-002",
      title: { en: "Open an SRF waiting for its PO", ms: "Buka SRF yang menunggu PO" },
      body: {
        en: "Your SRF is at Stage 2 now. Close it with the X at the top left, then in the SRF List click SRF-DEMO-002. Its quotation is done and it is waiting for the client's purchase order.",
        ms: "SRF anda kini di Peringkat 2. Tutupnya dengan X di bahagian atas kiri, kemudian dalam SRF List klik SRF-DEMO-002. Sebut harganya sudah siap dan ia menunggu pesanan belian pelanggan.",
      },
      page: `/contracts/${DEMO_CONTRACT}`,
      target: { selector: "a, button, td, span", text: "SRF-DEMO-002" },
      check: {
        kind: "dom",
        test: () => queryParam("srf") === String(DEMO_SRF_AT_PO) && exists('[aria-label="SRF record"]'),
      },
    },
    {
      id: "save-po",
      title: { en: "Stage 3: Purchase Order", ms: "Peringkat 3: Purchase Order" },
      body: {
        en: "ODOS opens an SRF at the stage it is waiting on, here Stage 3. The stage list on the left shows the stages already done. The client has sent PO-TUT-002 for the full quoted amount: enter PO No PO-TUT-002 and PO Value (MYR) equal to the quotation value, then click Save All.",
        ms: "ODOS membuka SRF pada peringkat yang sedang ditunggu, di sini Peringkat 3. Senarai peringkat di sebelah kiri menunjukkan peringkat yang sudah selesai. Pelanggan telah menghantar PO-TUT-002 untuk jumlah penuh sebut harga: masukkan PO No PO-TUT-002 dan PO Value (MYR) sama dengan nilai sebut harga, kemudian klik Save All.",
      },
      target: '[aria-label="SRF record"] input[name="poNo"]',
      hint: {
        en: "The quotation value is on Stage 2 (Quotation), and also in the SRF List. For SRF-DEMO-002 it is in the tens of thousands.",
        ms: "Nilai sebut harga ada di Peringkat 2 (Quotation), dan juga dalam SRF List. Untuk SRF-DEMO-002 ia dalam puluhan ribu.",
      },
      answer: {
        en: "PO No: PO-TUT-002. PO Value (MYR): 26500.",
        ms: "PO No: PO-TUT-002. PO Value (MYR): 26500.",
      },
      check: {
        kind: "request",
        method: "PATCH",
        path: new RegExp(`^/api/contracts/${DEMO_SRF_AT_PO}$`),
        validate: ({ body }) => {
          const b = body ?? {};
          const errors: Text[] = [];
          if (norm(b.poNo) !== "PO-TUT-002")
            errors.push(mistake("PO No should be PO-TUT-002.", "PO No sepatutnya PO-TUT-002."));
          if (Number(b.poValue) !== 26500)
            errors.push(
              mistake(
                "PO Value should equal the quotation value of this SRF.",
                "PO Value sepatutnya sama dengan nilai sebut harga SRF ini.",
              ),
            );
          return errors;
        },
      },
    },
    {
      id: "wrap-up",
      title: { en: "Stage 3 done", ms: "Peringkat 3 selesai" },
      body: {
        en: "SRF-DEMO-002 has moved on to Stage 4, Job Completion. The tick on the stage list and the progress bar show it. Job completion, the monthly cost summary, invoices and payment each get their own lesson next.",
        ms: "SRF-DEMO-002 telah bergerak ke Peringkat 4, Job Completion. Tanda pada senarai peringkat dan bar kemajuan menunjukkannya. Penyiapan kerja, ringkasan kos bulanan, invois dan bayaran masing-masing akan mempunyai pelajaran sendiri selepas ini.",
      },
      check: { kind: "next" },
    },
  ],
};
