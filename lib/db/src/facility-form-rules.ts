/** Facility E-Forms only. Browser-safe rules; no database or application imports. */
export const FORM_FIELD_TYPES = [
  "text",
  "textarea",
  "number",
  "date",
  "time",
  "select",
  "checkbox",
  "email",
  "phone",
  "radio",
  "multiselect",
] as const;
export type FormFieldType = (typeof FORM_FIELD_TYPES)[number];
export interface FormFieldDef {
  key: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  placeholder?: string;
  helpText?: string;
  options?: string[];
  /** Optional: old definitions retain their original presence-only validation. */
  validation?: {
    min?: number;
    max?: number;
    minLength?: number;
    maxLength?: number;
  };
  showWhen?: {
    fieldKey: string;
    operator: "equals" | "not_equals" | "includes" | "not_empty";
    value?: string | boolean;
  };
}
const empty = (v: unknown) =>
  v === undefined ||
  v === null ||
  v === "" ||
  (typeof v === "string" && !v.trim()) ||
  (Array.isArray(v) && !v.length);

/** Conditions may refer only to earlier questions, preventing cycles. Hidden parents hide descendants. */
export function visibleFormFields(
  fields: FormFieldDef[],
  values: Record<string, unknown>,
): FormFieldDef[] {
  const visible = new Set<string>();
  return fields.filter((f) => {
    const c = f.showWhen;
    if (c) {
      if (!visible.has(c.fieldKey)) return false;
      const v = Object.hasOwn(values, c.fieldKey)
        ? values[c.fieldKey]
        : undefined;
      if (
        c.operator === "not_empty"
          ? empty(v)
          : c.operator === "includes"
            ? !Array.isArray(v) || !v.includes(c.value)
            : empty(v) ||
              (c.operator === "equals"
                ? String(v) !== String(c.value)
                : String(v) === String(c.value))
      )
        return false;
    }
    visible.add(f.key);
    return true;
  });
}
export function validateFormValues(
  fields: FormFieldDef[],
  values: Record<string, unknown>,
): Record<string, string> {
  const errors: Record<string, string> = Object.create(null);
  for (const f of visibleFormFields(fields, values)) {
    const v = Object.hasOwn(values, f.key) ? values[f.key] : undefined;
    if (empty(v)) {
      if (f.required) errors[f.key] = "This question is required.";
      continue;
    }
    // Do not retroactively impose new type rules on legacy templates.
    if (!f.validation && f.type !== "radio" && f.type !== "multiselect")
      continue;
    const r = f.validation ?? {};
    let error = "";
    if (f.type === "checkbox") {
      if (typeof v !== "boolean") error = "Choose yes or no.";
    } else if (f.type === "multiselect") {
      if (
        !Array.isArray(v) ||
        v.some((x) => typeof x !== "string" || !f.options?.includes(x)) ||
        new Set(v).size !== v.length
      )
        error = "Choose from the available options.";
    } else if (
      typeof v !== "string" &&
      !(f.type === "number" && typeof v === "number")
    )
      error = "Enter a valid answer.";
    else {
      const s = String(v);
      if (
        (f.type === "select" || f.type === "radio") &&
        !f.options?.includes(s)
      )
        error = "Choose an available option.";
      if (f.type === "number") {
        const n = Number(v);
        if (!Number.isFinite(n)) error = "Enter a valid number.";
        else if (r.min !== undefined && n < r.min)
          error = `Minimum value is ${r.min}.`;
        else if (r.max !== undefined && n > r.max)
          error = `Maximum value is ${r.max}.`;
      }
      if (f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))
        error = "Enter a valid email address.";
      if (f.type === "phone" && !/^\+?[\d\s().-]{3,30}$/.test(s))
        error = "Enter a valid phone number.";
      if (f.type === "time" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(s))
        error = "Enter a valid time.";
      if (
        f.type === "date" &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(s) ||
          !Number.isFinite(Date.parse(s)) ||
          new Date(s).toISOString().slice(0, 10) !== s)
      )
        error = "Enter a valid date.";
      if (r.minLength !== undefined && s.length < r.minLength)
        error = `Use at least ${r.minLength} characters.`;
      if (r.maxLength !== undefined && s.length > r.maxLength)
        error = `Use no more than ${r.maxLength} characters.`;
    }
    if (error) errors[f.key] = error;
  }
  return { ...errors };
}
export function formDefinitionErrors(
  fields: FormFieldDef[],
): Record<string, string> {
  const errors: Record<string, string> = Object.create(null);
  const earlier = new Map<string, FormFieldDef>();
  for (const f of fields) {
    const r = f.validation;
    if (!f.label.trim()) errors[f.key] = "Enter a question label.";
    if (!f.key.trim() || earlier.has(f.key))
      errors[f.key] = "Question keys must be unique and non-empty.";
    if (
      ["select", "radio", "multiselect"].includes(f.type) &&
      (!f.options?.length ||
        ((!!f.validation || f.type !== "select") &&
          (f.options.some((o) => !o.trim()) ||
            new Set(f.options).size !== f.options.length)))
    )
      errors[f.key] = "Add unique, non-empty options.";
    if (
      r &&
      (Object.values(r).some((n) => n !== undefined && !Number.isFinite(n)) ||
        (r.min !== undefined && r.max !== undefined && r.min > r.max) ||
        (r.minLength !== undefined &&
          r.maxLength !== undefined &&
          r.minLength > r.maxLength) ||
        [r.minLength, r.maxLength].some(
          (n) => n !== undefined && (!Number.isInteger(n) || n < 0),
        ))
    )
      errors[f.key] = "Use valid limits; minimum must not exceed maximum.";
    if (f.showWhen) {
      const c = f.showWhen,
        parent = earlier.get(c.fieldKey);
      if (!parent)
        errors[f.key] =
          "Choose an earlier question for this condition (check question order).";
      else if (c.operator === "includes" && parent.type !== "multiselect")
        errors[f.key] =
          "Includes conditions need a multiple-selection question.";
      else if (
        c.operator !== "not_empty" &&
        (c.value === undefined || c.value === "")
      )
        errors[f.key] = "Enter a condition value.";
    }
    earlier.set(f.key, f);
  }
  return { ...errors };
}
/** Remove hidden answers, leaving historical submissions untouched. */
export function visibleFormValues(
  fields: FormFieldDef[],
  values: Record<string, unknown>,
) {
  const result = { ...values };
  const visible = new Set(visibleFormFields(fields, values).map((f) => f.key));
  for (const f of fields) if (!visible.has(f.key)) delete result[f.key];
  return result;
}
