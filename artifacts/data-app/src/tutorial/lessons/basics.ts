import type { Lesson } from "../types";
import { exists } from "../dom";

/**
 * ODOS Basics: finding your way around. Every later lesson assumes it.
 * Each step is checked on the screen itself, so the learner moves on only by
 * actually doing the thing.
 */
export const basicsLesson: Lesson = {
  id: "basics",
  module: "basics",
  title: { en: "ODOS basics", ms: "Asas ODOS" },
  summary: {
    en: "The sidebar, global search, notifications, presentation mode and your profile.",
    ms: "Bar sisi, carian global, notifikasi, mod pembentangan dan profil anda.",
  },
  minutes: 5,
  startPath: "/",
  steps: [
    {
      id: "welcome",
      title: { en: "Welcome to ODOS", ms: "Selamat datang ke ODOS" },
      body: {
        en: "You are in tutorial mode. The orange frame means everything on screen is dummy data and nothing you do is saved. Each step tells you what to do, and the lesson moves on only when you have done it correctly.",
        ms: "Anda berada dalam mod tutorial. Bingkai oren bermaksud semua di skrin ialah data contoh dan tiada apa yang anda lakukan akan disimpan. Setiap langkah memberitahu apa yang perlu dilakukan, dan pelajaran hanya diteruskan apabila anda melakukannya dengan betul.",
      },
      check: { kind: "next" },
    },
    {
      id: "open-module",
      title: { en: "Open a module", ms: "Buka modul" },
      body: {
        en: "The sidebar on the left lists the modules. Click Contract Management to open it.",
        ms: "Bar sisi di sebelah kiri menyenaraikan modul. Klik Contract Management untuk membukanya.",
      },
      target: '[data-tour="nav-group:Contract Management"]',
      check: {
        kind: "dom",
        test: () =>
          exists('[data-tour="nav-group:Contract Management"][data-state="open"]') ||
          exists('[data-tour="nav:/contracts"]'),
      },
      hint: {
        en: "If the sidebar is narrow (icons only), click the Contract Management icon, the first one under the logo.",
        ms: "Jika bar sisi sempit (ikon sahaja), klik ikon Contract Management, ikon pertama di bawah logo.",
      },
    },
    {
      id: "open-page",
      title: { en: "Open a page", ms: "Buka halaman" },
      body: {
        en: "Now click Contract Record. This is the list of every master contract.",
        ms: "Sekarang klik Contract Record. Ini ialah senarai semua kontrak induk.",
      },
      target: ['[data-tour="nav:/contracts"]', '[data-tour="nav-group:Contract Management"]'],
      check: { kind: "route", path: /^\/contracts\/?$/ },
    },
    {
      id: "open-search",
      title: { en: "Search anything", ms: "Cari apa sahaja" },
      body: {
        en: "Global search finds contracts, SRFs and other records across every module you can use. Click the search bar at the top, or press Ctrl + K.",
        ms: "Carian global mencari kontrak, SRF dan rekod lain dalam semua modul yang boleh anda gunakan. Klik bar carian di bahagian atas, atau tekan Ctrl + K.",
      },
      target: '[data-tour="header-search"]',
      check: { kind: "dom", test: () => exists("[cmdk-input]") },
    },
    {
      id: "search-open-srf",
      title: { en: "Find an SRF", ms: "Cari SRF" },
      body: {
        en: 'Type SRF-DEMO-002, then click the result under "SRF Records" to open it.',
        ms: 'Taip SRF-DEMO-002, kemudian klik hasil di bawah "SRF Records" untuk membukanya.',
      },
      target: "[cmdk-input]",
      page: "/contracts",
      check: { kind: "route", path: /^\/contracts\/900102\/edit$/ },
      hint: {
        en: "If the search box closed, click the search bar again. The result shows SRF-DEMO-002 with the description Heat exchanger cleaning crew.",
        ms: "Jika kotak carian tertutup, klik bar carian sekali lagi. Hasilnya menunjukkan SRF-DEMO-002 dengan keterangan Heat exchanger cleaning crew.",
      },
    },
    {
      id: "notifications",
      title: { en: "Notifications", ms: "Notifikasi" },
      body: {
        en: "The bell shows what needs your attention, such as SRFs past their end date. Click the bell.",
        ms: "Loceng menunjukkan perkara yang memerlukan perhatian anda, seperti SRF yang melepasi tarikh tamat. Klik loceng.",
      },
      target: '[data-tour="header-notifications"]',
      check: {
        kind: "dom",
        test: () => exists('[data-tour="header-notifications"][data-state="open"]'),
      },
    },
    {
      id: "present-on",
      title: { en: "Presentation mode", ms: "Mod pembentangan" },
      body: {
        en: "Before you share your screen with a client, turn on Present. It hides cost, profit and margin everywhere. Press Escape to close the notifications, then turn Present on.",
        ms: "Sebelum berkongsi skrin dengan pelanggan, hidupkan Present. Ia menyembunyikan kos, keuntungan dan margin di semua tempat. Tekan Escape untuk menutup notifikasi, kemudian hidupkan Present.",
      },
      target: '[data-tour="header-present"]',
      check: {
        kind: "dom",
        test: () => exists('[aria-label="Client presentation mode"][data-state="checked"]'),
      },
    },
    {
      id: "present-off",
      title: { en: "Turn it off again", ms: "Matikan semula" },
      body: {
        en: "Good. Turn Present off again when the client has gone.",
        ms: "Bagus. Matikan Present semula apabila pelanggan sudah tiada.",
      },
      target: '[data-tour="header-present"]',
      check: {
        kind: "dom",
        test: () => exists('[aria-label="Client presentation mode"][data-state="unchecked"]'),
      },
    },
    {
      id: "profile",
      title: { en: "Your profile", ms: "Profil anda" },
      body: {
        en: "Your name at the top right opens your menu. Open it and choose Account Profile. Your profile holds your signature, which ODOS prints on the documents you sign.",
        ms: "Nama anda di bahagian atas kanan membuka menu anda. Bukanya dan pilih Account Profile. Profil anda menyimpan tandatangan anda, yang dicetak oleh ODOS pada dokumen yang anda tandatangani.",
      },
      target: '[data-tour="header-user-menu"]',
      check: { kind: "route", path: /^\/account\/profile$/ },
    },
    {
      id: "wrap-up",
      title: { en: "You know your way around", ms: "Anda sudah tahu selok-belok" },
      body: {
        en: "That is the basics. The Tutorial button at the top (highlighted) opens the lessons again whenever you need them. Next, try the Contract Record lesson.",
        ms: "Itulah asasnya. Butang Tutorial di bahagian atas (yang ditanda) membuka semula pelajaran bila-bila masa anda perlukan. Seterusnya, cuba pelajaran Contract Record.",
      },
      target: '[data-tour="header-tutorial"]',
      check: { kind: "next" },
    },
  ],
};
