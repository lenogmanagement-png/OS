import type { Lesson } from "../types";
import { goStep, norm, readStep, rules, t, tabSelected } from "./helpers";

/** The weekly routine: progress update, alignment meeting action items, client contacts. */
export const weeklyProgressLesson: Lesson = {
  id: "weekly-progress",
  module: "contract_management",
  title: t("Weekly progress, alignment meeting and contacts", "Kemajuan mingguan, mesyuarat penjajaran dan kenalan"),
  summary: t(
    "Review the week, record a meeting action item and keep the client contact list current.",
    "Semak minggu ini, rekod item tindakan mesyuarat dan pastikan senarai kenalan pelanggan terkini.",
  ),
  minutes: 8,
  startPath: "/",
  steps: [
    readStep(
      "intro",
      t("The weekly routine", "Rutin mingguan"),
      t(
        "Each week the team reviews what closed, what is waiting for a PO, and what was agreed with the client. Three pages support it: Weekly Contract Progress Update, Alignment Meeting Minute and Contact Depository.",
        "Setiap minggu pasukan menyemak apa yang ditutup, apa yang menunggu PO, dan apa yang dipersetujui dengan pelanggan. Tiga halaman menyokongnya: Weekly Contract Progress Update, Alignment Meeting Minute dan Contact Depository.",
      ),
    ),
    goStep(
      "open-weekly",
      t("Open the weekly update", "Buka kemas kini mingguan"),
      t(
        "Open Contract Management, Weekly Contract Progress Update. The week runs Saturday to Friday.",
        "Buka Contract Management, Weekly Contract Progress Update. Minggu bermula Sabtu hingga Jumaat.",
      ),
      /^\/weekly-progress$/,
      { target: ['[data-tour="nav:/weekly-progress"]', '[data-tour="nav-group:Contract Management"]'] },
    ),
    {
      id: "pending-po",
      title: t("SRFs without a PO", "SRF tanpa PO"),
      body: t(
        "Click the Pending PO tab. It lists SRFs already running, or starting within days, that still have no purchase order. These are the ones to chase at the meeting.",
        "Klik tab Pending PO. Ia menyenaraikan SRF yang sudah berjalan, atau bermula dalam beberapa hari, yang masih tiada pesanan belian. Inilah yang perlu dikejar dalam mesyuarat.",
      ),
      page: "/weekly-progress",
      target: { selector: '[role="tab"]', text: "Pending PO" },
      check: { kind: "dom", test: () => tabSelected("Pending PO") },
    },
    goStep(
      "open-alignment",
      t("Open the meeting minute", "Buka minit mesyuarat"),
      t(
        "SRF-DEMO-003 starts in a few days with no quotation or PO. Record that as an action. Open Contract Management, Alignment Meeting Minute.",
        "SRF-DEMO-003 bermula dalam beberapa hari tanpa sebut harga atau PO. Rekodkan itu sebagai tindakan. Buka Contract Management, Alignment Meeting Minute.",
      ),
      /^\/alignment-meeting-minute$/,
      { target: ['[data-tour="nav:/alignment-meeting-minute"]', '[data-tour="nav-group:Contract Management"]'] },
    ),
    {
      id: "add-action",
      title: t("Record an action item", "Rekod item tindakan"),
      body: t(
        "Click Add Action Item. Action Item: Chase PO for SRF-DEMO-003. Add a short description, keep Status Open, pick a due date from today onwards, and assign Demo Aziz Rahman. Click Add Action Item to save.",
        "Klik Add Action Item. Action Item: Chase PO for SRF-DEMO-003. Tambah penerangan ringkas, kekalkan Status Open, pilih tarikh akhir dari hari ini dan seterusnya, dan tugaskan kepada Demo Aziz Rahman. Klik Add Action Item untuk simpan.",
      ),
      page: "/alignment-meeting-minute",
      target: { selector: "button", text: "Add Action Item" },
      hint: t(
        "Every action needs an owner and a due date, otherwise nobody follows it up. A due date in the past makes it overdue on day one.",
        "Setiap tindakan perlu pemilik dan tarikh akhir, jika tidak tiada siapa akan mengikutinya. Tarikh akhir yang sudah lepas menjadikannya lewat pada hari pertama.",
      ),
      answer: t(
        "Action Item: Chase PO for SRF-DEMO-003. Description: anything. Status: Open. Due Date: today or later. Assigned Personnel: Demo Aziz Rahman.",
        "Action Item: Chase PO for SRF-DEMO-003. Description: apa sahaja. Status: Open. Due Date: hari ini atau kemudian. Assigned Personnel: Demo Aziz Rahman.",
      ),
      check: {
        kind: "request",
        method: "POST",
        path: /^\/api\/contracts\/alignment-meeting-items$/,
        validate: ({ body }) => {
          const today = new Date().toISOString().slice(0, 10);
          return rules(
            [norm(body?.actionItem).includes("SRF-DEMO-003"), t("The action item should name SRF-DEMO-003.", "Item tindakan sepatutnya menyebut SRF-DEMO-003.")],
            [norm(body?.actionItem).includes("PO"), t("Say what is to be done: chase the PO.", "Nyatakan apa yang perlu dibuat: kejar PO.")],
            [body?.status === "Open", t("A new action is Open.", "Tindakan baharu berstatus Open.")],
            [String(body?.dueDate ?? "") >= today, t("Pick a due date from today onwards.", "Pilih tarikh akhir dari hari ini dan seterusnya.")],
            [norm(body?.assignedPersonnel).includes("AZIZ"), t("Assign it to Demo Aziz Rahman.", "Tugaskan kepada Demo Aziz Rahman.")],
          );
        },
      },
    },
    {
      id: "parking-lot",
      title: t("The parking lot", "Parking lot"),
      body: t(
        "Your item is under Open Action Item. Click the Parking Lot tab: it holds agendas raised before a meeting. After the meeting, Transfer All moves them to Open Action Item in one go.",
        "Item anda berada di bawah Open Action Item. Klik tab Parking Lot: ia memegang agenda yang dibangkitkan sebelum mesyuarat. Selepas mesyuarat, Transfer All memindahkannya ke Open Action Item sekali gus.",
      ),
      page: "/alignment-meeting-minute",
      target: { selector: '[role="tab"]', text: "Parking Lot" },
      check: { kind: "dom", test: () => tabSelected("Parking Lot") },
    },
    goStep(
      "open-contacts",
      t("Open the Contact Depository", "Buka Contact Depository"),
      t(
        "The client has a new contract engineer. Open Contract Management, Contact Depository.",
        "Pelanggan mempunyai jurutera kontrak baharu. Buka Contract Management, Contact Depository.",
      ),
      /^\/contact-depository$/,
      { target: ['[data-tour="nav:/contact-depository"]', '[data-tour="nav-group:Contract Management"]'] },
    ),
    {
      id: "add-contact",
      title: t("Add a client contact", "Tambah kenalan pelanggan"),
      body: t(
        "Click Add Contact. Full Name: Demo Farah Hassan. Position/Title: Contract Engineer. Email Address: farah@client.example.invalid. Claim Responsibility: Job completion sign off. Then save.",
        "Klik Add Contact. Full Name: Demo Farah Hassan. Position/Title: Contract Engineer. Email Address: farah@client.example.invalid. Claim Responsibility: Job completion sign off. Kemudian simpan.",
      ),
      page: "/contact-depository",
      target: { selector: "button", text: "Add Contact" },
      hint: t(
        "Claim Responsibility tells the team who to send which claim document to.",
        "Claim Responsibility memberitahu pasukan kepada siapa dokumen tuntutan tertentu perlu dihantar.",
      ),
      check: {
        kind: "request",
        method: "POST",
        path: /^\/api\/contacts$/,
        validate: ({ body }) =>
          rules(
            [norm(body?.fullName) === "DEMO FARAH HASSAN", t("Full Name should be Demo Farah Hassan.", "Full Name sepatutnya Demo Farah Hassan.")],
            [norm(body?.position) === "CONTRACT ENGINEER", t("Position/Title should be Contract Engineer.", "Position/Title sepatutnya Contract Engineer.")],
            [norm(body?.email) === "FARAH@CLIENT.EXAMPLE.INVALID", t("Email should be farah@client.example.invalid.", "Emel sepatutnya farah@client.example.invalid.")],
            [norm(body?.claimResponsibility).includes("JOB COMPLETION"), t("Claim Responsibility should be Job completion sign off.", "Claim Responsibility sepatutnya Job completion sign off.")],
          ),
      },
    },
    readStep(
      "wrap-up",
      t("Weekly routine done", "Rutin mingguan selesai"),
      t(
        "You reviewed the week, recorded an action with an owner and a date, and added a contact the whole team can find.",
        "Anda telah menyemak minggu ini, merekod tindakan dengan pemilik dan tarikh, dan menambah kenalan yang boleh dicari oleh seluruh pasukan.",
      ),
    ),
  ],
};
