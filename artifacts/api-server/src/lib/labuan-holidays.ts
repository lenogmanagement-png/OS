// Labuan (Federal Territory, Malaysia) public holidays used by the timesheet
// OCR plotting engine: any hours worked on these dates go to OT Sun/PH.
//
// Source: officeholidays.com Labuan tables for 2026 and 2027, checked
// 7 December 2026. Islamic holidays move with moon sighting and the
// government can gazette extra or in lieu days, so HR should confirm each
// year and add the next year here. One entry per date; a date that carries
// two holidays keeps both names.
export const LABUAN_PUBLIC_HOLIDAYS: Readonly<Record<string, string>> = {
  // 2026
  "2026-01-01": "New Year's Day",
  "2026-02-02": "Federal Territory Day",
  "2026-02-03": "Thaipusam (in lieu)",
  "2026-02-17": "Chinese New Year",
  "2026-02-18": "Chinese New Year Holiday",
  "2026-03-07": "Nuzul Al-Quran",
  "2026-03-20": "Hari Raya Aidilfitri Holiday",
  "2026-03-21": "Hari Raya Aidilfitri",
  "2026-03-22": "Hari Raya Aidilfitri Holiday",
  "2026-03-23": "Hari Raya Aidilfitri Holiday",
  "2026-05-01": "Labour Day",
  "2026-05-27": "Hari Raya Haji",
  "2026-05-30": "Pesta Kaamatan",
  "2026-05-31": "Wesak Day / Pesta Kaamatan",
  "2026-06-01": "Birthday of SPB Yang di-Pertuan Agong",
  "2026-06-17": "Awal Muharram",
  "2026-08-25": "Maulidur Rasul",
  "2026-08-31": "National Day",
  "2026-09-16": "Malaysia Day",
  "2026-11-08": "Deepavali",
  "2026-11-09": "Deepavali (in lieu)",
  "2026-12-25": "Christmas Day",
  // 2027
  "2027-01-01": "New Year's Day",
  "2027-02-01": "Federal Territory Day",
  "2027-02-06": "Chinese New Year",
  "2027-02-07": "Chinese New Year Holiday",
  "2027-02-24": "Nuzul Al-Quran",
  "2027-03-10": "Hari Raya Aidilfitri",
  "2027-03-11": "Hari Raya Aidilfitri Holiday",
  "2027-05-01": "Labour Day",
  "2027-05-17": "Hari Raya Haji",
  "2027-05-20": "Wesak Day",
  "2027-05-30": "Pesta Kaamatan",
  "2027-05-31": "Pesta Kaamatan",
  "2027-06-06": "Awal Muharram",
  "2027-06-07": "Birthday of SPB Yang di-Pertuan Agong",
  "2027-08-15": "Maulidur Rasul",
  "2027-08-31": "National Day",
  "2027-09-16": "Malaysia Day",
  "2027-10-29": "Deepavali",
  "2027-12-25": "Christmas Day",
};
