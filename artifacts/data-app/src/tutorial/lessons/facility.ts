import type { Lesson } from "../types";
import { dialogText, goStep, norm, readStep, rules, t } from "./helpers";

const nav = (href: string) => [`[data-tour="nav:${href}"]`, '[data-tour="nav-group:Facility Management"]'];

/** Tomorrow in the same YYYY-MM-DD shape the date inputs send, in local time. */
function tomorrow(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Facility Management: booking a vehicle, the clash rule, requests and e-form templates. */
export const facilityLesson: Lesson = {
  id: "facility",
  module: "facility_management",
  title: t("Bookings, e-forms and requests", "Tempahan, e-borang dan permohonan"),
  summary: t(
    "Book a company vehicle, see how ODOS stops a double booking, submit a request form and read the e-form templates.",
    "Tempah kenderaan syarikat, lihat bagaimana ODOS menghalang tempahan bertindih, hantar borang permohonan dan baca templat e-borang.",
  ),
  minutes: 7,
  startPath: "/",
  steps: [
    readStep(
      "intro",
      t("Facility Management", "Pengurusan Fasiliti"),
      t(
        "Facility Management holds one register for meeting rooms, vehicles and equipment, plus the e-forms staff use to ask for things such as stationery. The rooms, vehicles and bookings in this lesson are invented.",
        "Pengurusan Fasiliti memegang satu daftar untuk bilik mesyuarat, kenderaan dan peralatan, serta e-borang yang staf gunakan untuk memohon barang seperti alat tulis. Bilik, kenderaan dan tempahan dalam pelajaran ini adalah rekaan.",
      ),
    ),
    goStep(
      "open-bookings",
      t("Open the Booking System", "Buka Booking System"),
      t("In the sidebar, open Facility Management and click Booking System.", "Di bar sisi, buka Facility Management dan klik Booking System."),
      /^\/facility\/bookings$/,
      { target: nav("/facility/bookings") },
    ),
    {
      id: "pending-holds",
      title: t("Does Pending hold the slot?", "Adakah Pending memegang slot?"),
      body: t(
        "Look at the Demo Toyota Hilux booking for the client meeting in Kuantan. It is still Pending. Can someone else book the Hilux for that same time?",
        "Lihat tempahan Demo Toyota Hilux untuk mesyuarat pelanggan di Kuantan. Ia masih Pending. Bolehkah orang lain menempah Hilux untuk masa yang sama?",
      ),
      page: "/facility/bookings",
      hint: t("Hover the Pending card at the top: its note says what a Pending booking does.", "Halakan tetikus pada kad Pending di atas: notanya menerangkan apa yang dilakukan tempahan Pending."),
      answer: t(
        "No. A Pending booking already holds its slot until somebody decides it, the same as an Approved one.",
        "Tidak. Tempahan Pending sudah memegang slotnya sehingga seseorang membuat keputusan, sama seperti tempahan Approved.",
      ),
      check: {
        kind: "choice",
        options: [
          t("Yes, only Approved bookings hold a slot", "Ya, hanya tempahan Approved memegang slot"),
          t("No, a Pending booking already holds the slot", "Tidak, tempahan Pending sudah memegang slot"),
          t("Yes, if they book first thing in the morning", "Ya, jika mereka menempah awal pagi"),
        ],
        correct: 1,
        why: t(
          "Pending means waiting for a decision, and a waiting booking still blocks the time.",
          "Pending bermaksud menunggu keputusan, dan tempahan yang menunggu tetap menghalang masa itu.",
        ),
      },
    },
    {
      id: "see-clash",
      title: t("See a clash before it happens", "Lihat pertindihan sebelum berlaku"),
      body: t(
        "Click New Booking. Resource: Transport, Demo Nissan Urvan (VDM 2002). From date tomorrow, 08:00 to 10:00. Read the amber warning that appears, but do not save.",
        "Klik New Booking. Resource: Transport, Demo Nissan Urvan (VDM 2002). From date esok, 08:00 hingga 10:00. Baca amaran ambar yang muncul, tetapi jangan simpan.",
      ),
      page: "/facility/bookings",
      target: { selector: "button", text: "New Booking" },
      hint: t(
        "The Urvan already carries a crew to Plant P2 tomorrow from 07:00 to 09:00. Pick the Urvan and set tomorrow's date.",
        "Urvan sudah membawa krew ke Plant P2 esok dari 07:00 hingga 09:00. Pilih Urvan dan tetapkan tarikh esok.",
      ),
      check: { kind: "dom", test: () => dialogText().includes("This clashes with") },
    },
    {
      id: "clash-rule",
      title: t("What the warning means", "Maksud amaran itu"),
      body: t("If you clicked Create booking now, what would happen?", "Jika anda klik Create booking sekarang, apa yang akan berlaku?"),
      answer: t(
        "Saving is refused until one of the two bookings moves. The warning is the same rule the server enforces on save.",
        "Simpanan ditolak sehingga salah satu tempahan dipindahkan. Amaran itu ialah peraturan yang sama yang dikuatkuasakan pelayan semasa simpan.",
      ),
      check: {
        kind: "choice",
        options: [
          t("It saves anyway; the warning is only advice", "Ia tetap disimpan; amaran itu hanya nasihat"),
          t("It saves and the earlier booking is cancelled", "Ia disimpan dan tempahan awal dibatalkan"),
          t("It is refused until one of the bookings moves", "Ia ditolak sehingga salah satu tempahan dipindahkan"),
        ],
        correct: 2,
        why: t("Read the end of the amber warning again.", "Baca semula hujung amaran ambar itu."),
      },
    },
    {
      id: "book-hilux",
      title: t("Book the Hilux", "Tempah Hilux"),
      body: t(
        "Book the Hilux instead. Click New Booking again (the form closes when you answer here). Resource: Transport, Demo Toyota Hilux (VDM 1001). Purpose: DEMO Site inspection at Plant P2. Tomorrow, 08:00 to 12:00. Pick-up: Demo Office. Drop-off: Plant P2 gate. Passengers: 3. Department: Operation. Leave Status as Pending. Click Create booking.",
        "Tempah Hilux sebagai ganti. Klik New Booking sekali lagi (borang tertutup apabila anda menjawab di sini). Resource: Transport, Demo Toyota Hilux (VDM 1001). Purpose: DEMO Site inspection at Plant P2. Esok, 08:00 hingga 12:00. Pick-up: Demo Office. Drop-off: Plant P2 gate. Passengers: 3. Department: Operation. Biarkan Status sebagai Pending. Klik Create booking.",
      ),
      page: "/facility/bookings",
      target: { selector: "button", text: "New Booking" },
      hint: t(
        "Pick-up, Drop-off and Passengers only appear once a vehicle is picked. Status stays Pending: the approver decides, not the person asking.",
        "Pick-up, Drop-off dan Passengers hanya muncul selepas kenderaan dipilih. Status kekal Pending: pelulus yang membuat keputusan, bukan pemohon.",
      ),
      check: {
        kind: "request",
        method: "POST",
        path: /^\/api\/facility\/bookings$/,
        validate: ({ body }) =>
          rules(
            [Number(body?.resourceId) === 900702, t("Resource should be the Demo Toyota Hilux.", "Resource sepatutnya Demo Toyota Hilux.")],
            [norm(body?.purpose).includes("SITE INSPECTION"), t("Purpose should be DEMO Site inspection at Plant P2.", "Purpose sepatutnya DEMO Site inspection at Plant P2.")],
            [body?.startDate === tomorrow() && body?.endDate === tomorrow(), t("The booking should be for tomorrow.", "Tempahan sepatutnya untuk esok.")],
            [body?.startTime === "08:00" && body?.endTime === "12:00", t("Time should be 08:00 to 12:00.", "Masa sepatutnya 08:00 hingga 12:00.")],
            [!!String(body?.pickupLocation ?? "").trim() && !!String(body?.dropoffLocation ?? "").trim(), t("Fill in Pick-up and Drop-off.", "Isi Pick-up dan Drop-off.")],
            [Number(body?.passengers) === 3, t("Passengers should be 3.", "Passengers sepatutnya 3.")],
            [body?.status === "Pending", t("Leave Status as Pending: the approver decides, not the person asking.", "Biarkan Status sebagai Pending: pelulus yang membuat keputusan, bukan pemohon.")],
          ),
      },
    },
    goStep(
      "open-eforms",
      t("Open the e-form templates", "Buka templat e-borang"),
      t("In the sidebar, under Facility Management, click E-Form Templates.", "Di bar sisi, di bawah Facility Management, klik E-Form Templates."),
      /^\/facility\/e-forms$/,
      { target: nav("/facility/e-forms") },
    ),
    {
      id: "draft-template",
      title: t("Which form is not ready?", "Borang mana yang belum sedia?"),
      body: t(
        "Scroll to the Template directory. Which template can staff not use yet under New Request?",
        "Tatal ke Template directory. Templat mana yang belum boleh digunakan staf di bawah New Request?",
      ),
      page: "/facility/e-forms",
      answer: t("Courier Pickup: it is still a Draft, and only Published forms are offered.", "Courier Pickup: ia masih Draft, dan hanya borang Published yang ditawarkan."),
      check: {
        kind: "choice",
        options: [t("Vehicle Booking", "Vehicle Booking"), t("Stationery Request", "Stationery Request"), t("Courier Pickup", "Courier Pickup")],
        correct: 2,
        why: t("That form is Published. Look for the template whose status is Draft.", "Borang itu Published. Cari templat yang statusnya Draft."),
      },
    },
    goStep(
      "open-requests",
      t("Open My Requests", "Buka My Requests"),
      t(
        "Staff fill in the published forms under My Requests. In the tabs at the top of the page, click My Requests.",
        "Staf mengisi borang yang diterbitkan di My Requests. Dalam tab di bahagian atas halaman, klik My Requests.",
      ),
      /^\/facility\/my-requests$/,
      { target: 'nav[aria-label="Facility sections"] a[href="/facility/my-requests"]' },
    ),
    {
      id: "submit-request",
      title: t("Ask for printer toner", "Mohon toner pencetak"),
      body: t(
        "Click New Request and choose Stationery Request. Items needed: DEMO Printer toner, 2 boxes. Click Submit Request.",
        "Klik New Request dan pilih Stationery Request. Items needed: DEMO Printer toner, 2 boxes. Klik Submit Request.",
      ),
      page: "/facility/my-requests",
      target: { selector: "button", text: "New Request" },
      hint: t("The request gets an FM reference you can quote when you follow it up.", "Permohonan mendapat rujukan FM yang boleh anda sebut semasa susulan."),
      check: {
        kind: "request",
        method: "POST",
        path: /^\/api\/facility\/my-requests$/,
        validate: ({ body }) => {
          const values = (body?.values ?? {}) as Record<string, unknown>;
          return rules(
            [Number(body?.templateId) === 900722, t("Choose the Stationery Request form.", "Pilih borang Stationery Request.")],
            [norm(values.items).includes("TONER"), t("Items needed should be DEMO Printer toner, 2 boxes.", "Items needed sepatutnya DEMO Printer toner, 2 boxes.")],
          );
        },
      },
    },
    readStep(
      "wrap-up",
      t("Facility basics done", "Asas fasiliti selesai"),
      t(
        "A booking holds its slot from the moment it is saved, so cancel the ones you no longer need. Follow up requests under My Requests with their FM reference. Designated facility staff review requests under Request Management.",
        "Tempahan memegang slotnya sebaik sahaja disimpan, jadi batalkan yang tidak lagi diperlukan. Buat susulan permohonan di My Requests dengan rujukan FM. Staf fasiliti yang dilantik menyemak permohonan di Request Management.",
      ),
    ),
  ],
};
