import type { Lesson } from "../types";
import { exists } from "../dom";
import { norm, onSrf, readStep, rules, t } from "./helpers";

const SRF = 900202;
const PATH = new RegExp(`^/api/contracts/${SRF}$`);
const ymd = (v: unknown) => String(v ?? "").slice(0, 10);

/** Stages 5 and 6: invoice, service confirmation, sent for payment, paid. */
export const srfInvoicePaymentLesson: Lesson = {
  id: "srf-invoice-payment",
  module: "contract_management",
  title: t("Invoice, submission and payment", "Invois, penyerahan dan bayaran"),
  summary: t(
    "Check an approved invoice, record the service confirmation and payment submission, then close the SRF when the money arrives.",
    "Semak invois yang diluluskan, rekod pengesahan perkhidmatan dan penyerahan bayaran, kemudian tutup SRF apabila wang diterima.",
  ),
  minutes: 7,
  startPath: "/contracts",
  steps: [
    readStep(
      "intro",
      t("From invoice to cash", "Dari invois ke tunai"),
      t(
        "Stage 5 is the invoice, approved through its own Finalise and Approve workflow. Stage 6 follows the paperwork to the client and the money back: the SRF's status, the service confirmation (SC) date, the date it was sent for payment, and the payment status. SRF-DEMO-102 has its invoice approved and is waiting at Stage 6.",
        "Peringkat 5 ialah invois, diluluskan melalui aliran Finalise dan Approve tersendiri. Peringkat 6 menjejak dokumen ke pelanggan dan wang kembali: status SRF, tarikh pengesahan perkhidmatan (SC), tarikh dihantar untuk bayaran, dan status bayaran. SRF-DEMO-102 sudah diluluskan invoisnya dan menunggu di Peringkat 6.",
      ),
    ),
    {
      id: "open-srf",
      title: t("Open SRF-DEMO-102", "Buka SRF-DEMO-102"),
      body: t(
        "In Contract Record, open CTR-DEMO-0002, then click SRF-DEMO-102 in its SRF List.",
        "Dalam Contract Record, buka CTR-DEMO-0002, kemudian klik SRF-DEMO-102 dalam SRF List.",
      ),
      page: "/contracts/900002",
      target: [{ selector: "a, button, td, span", text: "SRF-DEMO-102" }, { selector: "a, td, span", text: "CTR-DEMO-0002" }],
      check: { kind: "dom", test: () => onSrf(SRF) },
    },
    {
      id: "check-invoice",
      title: t("Stage 5: check the invoice", "Peringkat 5: semak invois"),
      body: t(
        "Click 5 Invoice Approval in the stage list. The invoice number, date and amount are here, and the approval shows it is locked. A change after approval needs Revise with a reason, which keeps the history.",
        "Klik 5 Invoice Approval dalam senarai peringkat. Nombor invois, tarikh dan jumlah ada di sini, dan kelulusan menunjukkan ia dikunci. Perubahan selepas kelulusan memerlukan Revise dengan sebab, yang menyimpan sejarah.",
      ),
      target: { selector: "button", text: "Invoice Approval" },
      check: { kind: "dom", test: () => exists({ selector: "label", text: "Our Invoice No" }) },
    },
    {
      id: "submit",
      title: t("Stage 6: SC and sent for payment", "Peringkat 6: SC dan dihantar untuk bayaran"),
      body: t(
        "Go to 6 Submission & Payment. Set Status to Complete. Under Pre-Submission PO enter the PO the claim is billed against: PO-DEMO-102 for 15,800. The client signed the service confirmation on 18 November (SC Date) and the claim went to their payment system on 20 November (Sent for Payment Date). Click Save All.",
        "Pergi ke 6 Submission & Payment. Tetapkan Status kepada Complete. Di bawah Pre-Submission PO masukkan PO yang dibilkan: PO-DEMO-102 untuk 15,800. Pelanggan menandatangani pengesahan perkhidmatan pada 18 November (SC Date) dan tuntutan dihantar ke sistem bayaran mereka pada 20 November (Sent for Payment Date). Klik Save All.",
      ),
      target: [{ selector: "button", text: "Invoiced" }, { selector: "button", text: "Submission & Payment" }],
      hint: t(
        "SC Date opens only after the Pre-Submission PO number and amount are filled. Entering the Sent for Payment Date sets Payment Status to Sent for Payment for you.",
        "SC Date hanya dibuka selepas nombor dan jumlah Pre-Submission PO diisi. Memasukkan Sent for Payment Date menetapkan Payment Status kepada Sent for Payment secara automatik.",
      ),
      answer: t(
        "Status: Complete. PO Number: PO-DEMO-102. PO Amount: 15800. SC Date: 18 November. Sent for Payment Date: 20 November.",
        "Status: Complete. PO Number: PO-DEMO-102. PO Amount: 15800. SC Date: 18 November. Sent for Payment Date: 20 November.",
      ),
      check: {
        kind: "request",
        method: "PATCH",
        path: PATH,
        validate: ({ body }) =>
          rules(
            [body?.srfSubmission === "Complete", t("Status should be Complete.", "Status sepatutnya Complete.")],
            [norm(body?.actualPoNo) === "PO-DEMO-102", t("Pre-Submission PO Number should be PO-DEMO-102.", "PO Number Pre-Submission sepatutnya PO-DEMO-102.")],
            [Number(body?.actualPoAmount) === 15800, t("PO Amount should be 15800.", "PO Amount sepatutnya 15800.")],
            [ymd(body?.scSubmissionDate).slice(5) === "11-18", t("SC Date should be 18 November.", "SC Date sepatutnya 18 November.")],
            [ymd(body?.erpDate).slice(5) === "11-20", t("Sent for Payment Date should be 20 November.", "Sent for Payment Date sepatutnya 20 November.")],
            [body?.paymentStatus === "Sent for Payment", t("Payment Status should be Sent for Payment: the money has not arrived yet.", "Payment Status sepatutnya Sent for Payment: wang belum diterima.")],
          ),
      },
    },
    readStep(
      "expected-payment",
      t("Expected payment", "Jangkaan bayaran"),
      t(
        "Expected Payment Date has filled itself in: 20 November plus CTR-DEMO-0002's 60 day payment term. That date drives the payment follow up lists, which is why the payment term on the contract must be right.",
        "Expected Payment Date telah terisi sendiri: 20 November ditambah terma bayaran 60 hari CTR-DEMO-0002. Tarikh itu memacu senarai susulan bayaran, sebab itulah terma bayaran pada kontrak mesti betul.",
      ),
    ),
    {
      id: "paid",
      title: t("The money arrives", "Wang diterima"),
      body: t(
        "Finance confirms the client has paid. Scroll down to Payment Status, change it to Received Payment and click Save All.",
        "Kewangan mengesahkan pelanggan telah membayar. Tatal ke bawah ke Payment Status, tukar kepada Received Payment dan klik Save All.",
      ),
      target: { selector: "button", text: "Sent for Payment" },
      check: {
        kind: "request",
        method: "PATCH",
        path: PATH,
        validate: ({ body }) =>
          rules(
            [body?.paymentStatus === "Received Payment", t("Payment Status should be Received Payment.", "Payment Status sepatutnya Received Payment.")],
            [norm(body?.srfSubmission) === "COMPLETE", t("Keep Status as Complete.", "Kekalkan Status sebagai Complete.")],
          ),
      },
    },
    readStep(
      "wrap-up",
      t("SRF closed", "SRF ditutup"),
      t(
        "All six stages are done, so SRF-DEMO-102 is Closed and counts as Paid on the dashboard. That is the full life of an SRF, from request to cash.",
        "Kesemua enam peringkat selesai, jadi SRF-DEMO-102 kini Closed dan dikira sebagai Paid di papan pemuka. Itulah kitaran penuh SRF, dari permintaan hingga tunai.",
      ),
    ),
  ],
};
