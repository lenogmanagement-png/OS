export const SOR_TYPES = ["Fixed SoR", "Support Services SoR", "Direct SoR", "Samur SOR"];

/** Rate lines, quotations, tickets and costs shared by the two custom SoRs. */
export function usesCustomSor(type: string | null | undefined) {
  return type === "Direct SoR" || type === "Samur SOR";
}
