import type { WorkloadStaff } from "./workload-api";

export const WORKLOAD_DEPARTMENTS = [
  "Contract Management",
  "OEBT",
  "HSE",
  "Administrative",
  "Warehouse",
];
const colors: Record<string, string> = {
  "Contract Management": "#dc9254",
  OEBT: "#3d9eaf",
  HSE: "#8571b3",
  Administrative: "#a1b96b",
  Warehouse: "#ca7779",
};
export function departmentColor(name: string) {
  let hash = 0;
  for (const char of name) hash = ((hash << 5) - hash + char.charCodeAt(0)) | 0;
  return (
    colors[name] ??
    `#${[0, 8, 16].map((shift) => (75 + ((hash >>> shift) % 110)).toString(16).padStart(2, "0")).join("")}`
  );
}
export function mixColor(
  color: string,
  target: "white" | "black",
  amount: number,
) {
  return `#${[1, 3, 5]
    .map((start) =>
      Math.round(
        parseInt(color.slice(start, start + 2), 16) * (1 - amount) +
          (target === "white" ? 255 : 0) * amount,
      )
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}
export function employeeColors(person: WorkloadStaff, roster: WorkloadStaff[]) {
  const colleagues = roster
    .filter((p) => p.department === person.department)
    .sort((a, b) => a.id - b.id);
  const shade =
    Math.max(
      0,
      colleagues.findIndex((p) => p.id === person.id),
    ) / Math.max(1, colleagues.length - 1);
  const base = departmentColor(person.department);
  return {
    background: mixColor(base, "white", 0.9 - shade * 0.24),
    border: mixColor(base, "white", 0.4 - shade * 0.2),
    accent: mixColor(base, "black", 0.32 + shade * 0.12),
  };
}
export function sortWorkloadDepartments(a: string, b: string) {
  const index = (name: string) => {
    const i = WORKLOAD_DEPARTMENTS.indexOf(name);
    return i < 0 ? 99 : i;
  };
  return index(a) - index(b) || a.localeCompare(b);
}
