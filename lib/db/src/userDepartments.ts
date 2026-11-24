export const DEPARTMENTS = [
  "Operation",
  "Finance",
  "Project",
  "Sales",
  "Technical",
  "Human Resource",
] as const;

export type Department = (typeof DEPARTMENTS)[number];

export function isDepartment(value: unknown): value is Department {
  return DEPARTMENTS.some((department) => department === value);
}
