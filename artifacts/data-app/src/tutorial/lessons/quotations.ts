import type { Lesson } from "../types";
import { goStep, norm, readStep, rules, t, visibleText } from "./helpers";

const quoteId = (m: Record<string, unknown>) => String(m.initialQuotationId ?? "");

/** Quotation Running Number and Initial Quotation. */
export const quotationsLesson: Lesson = {
  id: "quotations",
  module: "contract_management",
  title: t("Quotations and running numbers", "Sebut harga dan nombor larian"),
  summary: t(
    "Take the next quotation number for an SRF, then draft, price and finalise a free text quotation with it.",
    "Ambil nombor sebut harga seterusnya untuk SRF, kemudian draf, letak harga dan muktamadkan sebut harga teks bebas dengannya.",
  ),
  minutes: 8,
  startPath: "/",
  steps: [
    readStep(
      "intro",
      t("One number per quotation", "Satu nombor bagi setiap sebut harga"),
      t(
        "Quotation numbers run in one series for the whole year (QT-MP-YYMM_NNN). Always take the next number from Quotation Running Number, never make one up, so no two quotations share a number. SRF-DEMO-003 needs a quotation: you will number it, draft it and finalise it.",
        "Nombor sebut harga berjalan dalam satu siri untuk sepanjang tahun (QT-MP-YYMM_NNN). Sentiasa ambil nombor seterusnya daripada Quotation Running Number, jangan reka sendiri, supaya tiada dua sebut harga berkongsi nombor. SRF-DEMO-003 memerlukan sebut harga: anda akan menomborkannya, mendrafnya dan memuktamadkannya.",
      ),
    ),
    goStep(
      "open-running",
      t("Open Quotation Running Number", "Buka Quotation Running Number"),
      t(
        "In the sidebar, open Contract Management, then Quotation, then Quotation Running Number.",
        "Di bar sisi, buka Contract Management, kemudian Quotation, kemudian Quotation Running Number.",
      ),
      /^\/quotation-running-numbers$/,
      { target: ['[data-tour="nav:/quotation-running-numbers"]', '[data-tour="nav-group:Quotation"]', '[data-tour="nav-group:Contract Management"]'] },
    ),
    {
      id: "generate",
      title: t("Take the next number", "Ambil nombor seterusnya"),
      body: t(
        "Click Generate Next Number, enter the SRF reference SRF-DEMO-003, and click Generate. Note the number you get.",
        "Klik Generate Next Number, masukkan rujukan SRF SRF-DEMO-003, dan klik Generate. Catat nombor yang anda dapat.",
      ),
      page: "/quotation-running-numbers",
      target: { selector: "button", text: "Generate Next Number" },
      answer: t("SRF reference: SRF-DEMO-003.", "Rujukan SRF: SRF-DEMO-003."),
      check: {
        kind: "request",
        method: "POST",
        path: /^\/api\/quotation-running-numbers\/generate$/,
        validate: ({ body }) =>
          rules([norm(body?.srfReference) === "SRF-DEMO-003", t("The number is for SRF-DEMO-003.", "Nombor ini untuk SRF-DEMO-003.")]),
        onPass: (_req, res, memory) => {
          memory.quotationNo = (res as { quotationNo?: string } | null)?.quotationNo;
        },
      },
    },
    goStep(
      "open-initial",
      t("Open Initial Quotation", "Buka Initial Quotation"),
      t(
        "The number is now taken for SRF-DEMO-003 and shows at the top of the list. Now open Quotation, Initial Quotation.",
        "Nombor itu kini diambil untuk SRF-DEMO-003 dan dipaparkan di atas senarai. Sekarang buka Quotation, Initial Quotation.",
      ),
      /^\/initial-quotation$/,
      { target: ['[data-tour="nav:/initial-quotation"]', '[data-tour="nav-group:Quotation"]', '[data-tour="nav-group:Contract Management"]'] },
    ),
    {
      id: "new-free-text",
      title: t("Start a free text quotation", "Mulakan sebut harga teks bebas"),
      body: t(
        "Click New Quotation. Follow Contract SoR builds lines from the contract's Schedule of Rate. This job is outside it, so choose Free Text and click Create & Start.",
        "Klik New Quotation. Follow Contract SoR membina baris daripada Schedule of Rate kontrak. Kerja ini di luarnya, jadi pilih Free Text dan klik Create & Start.",
      ),
      page: "/initial-quotation",
      target: { selector: "button", text: "New Quotation" },
      check: {
        kind: "request",
        method: "POST",
        path: /^\/api\/initial-quotations$/,
        validate: ({ body }) => rules([body?.mode === "free_text", t("Choose Free Text, not Follow Contract SoR.", "Pilih Free Text, bukan Follow Contract SoR.")]),
        onPass: (_req, res, memory) => {
          memory.initialQuotationId = (res as { id?: number } | null)?.id;
        },
      },
    },
    {
      id: "header",
      title: t("Fill in the header", "Isi bahagian kepala"),
      body: t(
        "Fill in: Quotation No. (the number you just generated), Client Name Demo Petrochemical Sdn Bhd, SRF No SRF-DEMO-003, Subject DEMO Valve servicing support. Then click Save at the top.",
        "Isikan: Quotation No. (nombor yang baru anda jana), Client Name Demo Petrochemical Sdn Bhd, SRF No SRF-DEMO-003, Subject DEMO Valve servicing support. Kemudian klik Save di bahagian atas.",
      ),
      page: (m) => `/initial-quotation/${quoteId(m)}`,
      target: { selector: "button", text: "Save" },
      hint: t(
        "The quotation number is on Quotation Running Number, in the row for SRF-DEMO-003. It starts with QT-MP-.",
        "Nombor sebut harga ada di Quotation Running Number, pada baris SRF-DEMO-003. Ia bermula dengan QT-MP-.",
      ),
      answer: t(
        "Quotation No.: the QT-MP number generated for SRF-DEMO-003. Client Name: Demo Petrochemical Sdn Bhd. SRF No: SRF-DEMO-003. Subject: DEMO Valve servicing support.",
        "Quotation No.: nombor QT-MP yang dijana untuk SRF-DEMO-003. Client Name: Demo Petrochemical Sdn Bhd. SRF No: SRF-DEMO-003. Subject: DEMO Valve servicing support.",
      ),
      check: {
        kind: "request",
        method: "PATCH",
        path: /^\/api\/initial-quotations\/\d+$/,
        // Each field also saves on its own when you leave it; the Save
        // button sends them all together, and that is the one judged.
        when: ({ body }) => !!body && "subject" in body && "srfNo" in body && "clientName" in body,
        validate: ({ body }, memory) =>
          rules(
            [norm(body?.quotationNo) === norm(memory.quotationNo), t("Quotation No. should be the number you generated for SRF-DEMO-003.", "Quotation No. sepatutnya nombor yang anda jana untuk SRF-DEMO-003.")],
            [norm(body?.clientName) === "DEMO PETROCHEMICAL SDN BHD", t("Client Name should be Demo Petrochemical Sdn Bhd.", "Client Name sepatutnya Demo Petrochemical Sdn Bhd.")],
            [norm(body?.srfNo) === "SRF-DEMO-003", t("SRF No should be SRF-DEMO-003.", "SRF No sepatutnya SRF-DEMO-003.")],
            [norm(body?.subject).includes("VALVE SERVICING"), t("Subject should be DEMO Valve servicing support.", "Subject sepatutnya DEMO Valve servicing support.")],
          ),
      },
    },
    {
      id: "add-line",
      title: t("Price the job", "Letak harga kerja"),
      body: t(
        "Click Add Line. Description: Valve technician, day shift. Unit Qty: 4. Unit: Man-day. Unit Price: 380. Each cell saves when you leave it. The line total should read 1,520.00.",
        "Klik Add Line. Description: Valve technician, day shift. Unit Qty: 4. Unit: Man-day. Unit Price: 380. Setiap sel disimpan apabila anda meninggalkannya. Jumlah baris sepatutnya 1,520.00.",
      ),
      page: (m) => `/initial-quotation/${quoteId(m)}`,
      target: { selector: "button", text: "Add Line" },
      hint: t("Press Tab after the last number so the cell saves.", "Tekan Tab selepas nombor terakhir supaya sel disimpan."),
      check: { kind: "dom", test: () => visibleText("main tbody").includes("1,520.00") },
    },
    {
      id: "finalize",
      title: t("Finalise", "Muktamadkan"),
      body: t(
        "Check the quotation reads right, then click Finalize. Print / Save PDF gives the document to send the client.",
        "Semak sebut harga betul, kemudian klik Finalize. Print / Save PDF memberikan dokumen untuk dihantar kepada pelanggan.",
      ),
      page: (m) => `/initial-quotation/${quoteId(m)}`,
      target: { selector: "button", text: "Finalize" },
      check: {
        kind: "request",
        method: "PATCH",
        path: /^\/api\/initial-quotations\/\d+$/,
        when: ({ body }) => !!body && "status" in body,
        validate: ({ body }) => rules([body?.status === "final", t("Click Finalize.", "Klik Finalize.")]),
      },
    },
    readStep(
      "wrap-up",
      t("Quotation done", "Sebut harga selesai"),
      t(
        "SRF-DEMO-003 has its number and a final quotation. On the SRF itself, Stage 2 (Quotation) takes the same number and value.",
        "SRF-DEMO-003 kini mempunyai nombor dan sebut harga muktamad. Pada SRF itu sendiri, Peringkat 2 (Quotation) mengambil nombor dan nilai yang sama.",
      ),
    ),
  ],
};
