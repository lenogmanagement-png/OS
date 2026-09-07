/**
 * The PPE inspection checklist, exactly as it appears on the form.
 *
 * This is the single definition of the form: the wizard renders from it and
 * the read-back view labels stored answers from it. Keys are stored in the
 * database against every answer, so they are **append-only** — renaming one
 * orphans the answers already filed under it. Add items, never rename.
 */

export type PpeChecklistItem = { key: string; label: string };
export type PpeChecklistGroup = {
  key: string;
  title: string;
  items: PpeChecklistItem[];
};

export const PPE_CHECKLIST: PpeChecklistGroup[] = [
  {
    key: "eye_face",
    title: "Eye and Face Protection",
    items: [
      { key: "eye_face.1", label: "Eye and face protection appropriate to the hazard used" },
      { key: "eye_face.2", label: "Side protectors used where flying objects hazard used" },
      { key: "eye_face.3", label: "Filter lenses with appropriate shade number" },
      { key: "eye_face.4", label: "Maintained per manufacturer's recommendations" },
    ],
  },
  {
    key: "head",
    title: "Head Protection",
    items: [
      { key: "head.1", label: "Safety helmet used where there is a potential for head injury from falling object" },
      { key: "head.2", label: "Is the safety helmet tamper with chemical paint" },
      { key: "head.3", label: "Does the safety helmet harness still usable" },
      { key: "head.4", label: "Maintained per manufacturer's recommendations" },
    ],
  },
  {
    key: "foot",
    title: "Foot Protection",
    items: [
      { key: "foot.1", label: "Appropriate for protection from falling or rolling objects" },
      { key: "foot.2", label: "Appropriate for protection from object piercing the sole" },
      { key: "foot.3", label: "Is the safety boots wear and tear" },
      { key: "foot.4", label: "Maintained per manufacturer's recommendations" },
    ],
  },
  {
    key: "hands",
    title: "Hands Protection",
    items: [
      { key: "hands.1", label: "Hands protection appropriate to the job or hazards" },
      { key: "hands.2", label: "Is the hand glove wear and tear" },
      { key: "hands.3", label: "Maintained per manufacturer's recommendations" },
    ],
  },
  {
    key: "other",
    title: "Other Related Issues",
    items: [
      { key: "other.1", label: "Appropriate PPE available for hot work (e.g. cutting, welding, blasting and painting)" },
      { key: "other.2", label: "Fire watcher vest used when working as a fire watcher?" },
      { key: "other.3", label: "Is appropriate mask necessary for this activity?" },
      { key: "other.4", label: "Is the mask type suitable for this activity? (e.g. N95)" },
      { key: "other.5", label: "Is the coverall type suitable for activity? (e.g. fire retardant)" },
      { key: "other.6", label: "Coverall maintained per manufacturer's recommendation?" },
      { key: "other.7", label: "Is hearing protection being used? (If applicable)" },
    ],
  },
];

/** Every item, flattened — for counting and for building a blank answer set. */
export const PPE_CHECKLIST_ITEMS: PpeChecklistItem[] = PPE_CHECKLIST.flatMap(
  (g) => g.items,
);

/** Labels by key, so a stored answer can be read back even after the form grows. */
export const PPE_ITEM_LABELS: Record<string, string> = Object.fromEntries(
  PPE_CHECKLIST_ITEMS.map((i) => [i.key, i.label]),
);

export type PpeCompliance = "yes" | "no" | "na";

export const PPE_COMPLIANCE_OPTIONS: { value: PpeCompliance; label: string }[] = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
  { value: "na", label: "N/A" },
];

/** 5MB, matching the limit multer enforces on the server. */
export const MAX_SNAPSHOT_BYTES = 5 * 1024 * 1024;
