/**
 * The briefing checklist from page 3 of LENOG-ISO-HSE-F02 (rev.1),
 * transcribed as-is — same sections, same order, same wording, including the
 * repeated "Others" lines and the duplicated "Gloves & hearing Protection"
 * that appears under both PPE and General Safety Precaution.
 *
 * The paper form lays these out as pairs of columns; the pairing is kept here
 * so the printed report matches the document people already know.
 */
export const TOOLBOX_CHECKLIST: {
  left: { section: string; items: string[] };
  right: { section: string; items: string[] };
}[] = [
  {
    left: {
      section: "Lesson Learned",
      items: [
        "Lesson Learnt from Incident",
        "Unsafe Act",
        "Rules Violation",
        "Infringement",
      ],
    },
    right: {
      section: "Safety / Responsibility",
      items: ["Standby man", "Fire Watcher", "Workers", "Work Leaders"],
    },
  },
  {
    left: {
      section: "PPE",
      items: [
        "Safety Glasses, Goggles, face shield",
        "Safety Helmets, Safety Shoes",
        "Respirators, Dust Mask, BA Sets",
        "Full Body Harness",
        "Gloves & hearing Protection",
      ],
    },
    right: {
      section: "Housekeeping",
      items: [
        "Schedule Waste",
        "Housekeeping Working Area / After Work",
        "Scrap Metals",
        "Combustible & Flammable Materials",
      ],
    },
  },
  {
    left: {
      section: "Tools & Equipment",
      items: [
        "Lifting Equipment & Gears",
        "Hand Tools",
        "Power Tools",
        "Cranes, Compressors & Generators",
        "Others",
      ],
    },
    right: {
      section: "Work Area Precautions",
      items: [
        "Scaffolding",
        "Ladders / Access",
        "Working on Heights",
        "Working on Slippery Areas",
        "Others",
      ],
    },
  },
  {
    left: {
      section: "Fire Prevention",
      items: [
        "Smoking Area",
        "Fire Alarms",
        "Gas Detectors",
        "Hot Works",
        "Others",
      ],
    },
    right: {
      section: "Safe Working Procedures",
      items: [
        "Permit to work",
        "Job Safety Analysis",
        "Lifting Plan",
        "Confined Space",
        "Other",
      ],
    },
  },
  {
    left: {
      section: "General Safety Precaution / Rules",
      items: [
        "Rest Area",
        "Personnel Cleanliness",
        "Site & Portable Toilets",
        "Eating in Manufacturing Area",
        "Gloves & hearing Protection",
      ],
    },
    right: {
      section: "General Safety Precaution / Rules (cont.)",
      items: [
        "Signals and Barricades",
        "Chemicals Handling",
        "Others",
        "Combustible & Flammable Materials",
      ],
    },
  },
];

/**
 * Stable key for a ticked item. Section-qualified because the form repeats
 * labels — "Others" alone identifies four different lines.
 */
export function checklistKey(section: string, item: string): string {
  return `${section}::${item}`;
}
