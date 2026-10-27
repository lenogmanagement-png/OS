import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  visibleFormFields,
  validateFormValues,
  type FormFieldDef,
} from "../../../../lib/db/src/facility-form-rules";

/** Shared only by Facility E-Forms and their optional booking attachments. */
export function FacilityFormRenderer({
  fields,
  values,
  onChange,
  disabled = false,
  showErrors = false,
}: {
  fields: FormFieldDef[];
  values: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
  disabled?: boolean;
  showErrors?: boolean;
}) {
  const prefix = useId();
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const errors = validateFormValues(fields, values);
  if (!fields.length)
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">
        Add questions to preview your form.
      </p>
    );
  return (
    <div className="space-y-5">
      {visibleFormFields(fields, values).map((f) => {
        const id = `${prefix}-${f.key}`,
          v = Object.hasOwn(values, f.key) ? values[f.key] : undefined;
        const error =
          showErrors || Object.hasOwn(touched, f.key)
            ? Object.hasOwn(errors, f.key)
              ? errors[f.key]
              : undefined
            : undefined;
        const change = (next: unknown) => {
          setTouched((t) => ({ ...t, [f.key]: true }));
          onChange(f.key, next);
        };
        const common = {
          id,
          disabled,
          placeholder: f.placeholder,
          "aria-invalid": !!error,
          "aria-describedby": `${id}-help ${id}-error`,
          onBlur: () => setTouched((t) => ({ ...t, [f.key]: true })),
        };
        return (
          <div key={f.key} className="space-y-2">
            <Label htmlFor={id}>
              {f.label || "Untitled question"}{" "}
              <span
                className={
                  f.required
                    ? "text-destructive"
                    : "text-xs font-normal text-muted-foreground"
                }
              >
                {f.required ? "*" : "(optional)"}
              </span>
            </Label>
            {f.type === "textarea" ? (
              <Textarea
                {...common}
                rows={3}
                value={String(v ?? "")}
                onChange={(e) => change(e.target.value)}
              />
            ) : f.type === "select" ? (
              <Select
                disabled={disabled}
                value={typeof v === "string" ? v : ""}
                onValueChange={change}
              >
                <SelectTrigger {...common}>
                  <SelectValue
                    placeholder={f.placeholder || "Select an option"}
                  />
                </SelectTrigger>
                <SelectContent>
                  {(f.options ?? []).filter(Boolean).map((o) => (
                    <SelectItem key={o} value={o}>
                      {o}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : f.type === "checkbox" ? (
              <div className="flex items-center gap-2">
                <Checkbox
                  {...common}
                  checked={v === true}
                  onCheckedChange={(x) => change(x === true)}
                />
                <Label htmlFor={id} className="font-normal">
                  {f.placeholder || "Yes"}
                </Label>
              </div>
            ) : f.type === "radio" || f.type === "multiselect" ? (
              <fieldset
                id={id}
                disabled={disabled}
                aria-label={f.label}
                aria-describedby={`${id}-help ${id}-error`}
                className="space-y-2 rounded-lg border p-3"
              >
                {(f.options ?? []).map((o, i) => (
                  <label key={o} className="flex items-center gap-2 text-sm">
                    <input
                      id={`${id}-${i}`}
                      name={id}
                      type={f.type === "radio" ? "radio" : "checkbox"}
                      className="accent-primary"
                      checked={
                        f.type === "radio"
                          ? v === o
                          : Array.isArray(v) && v.includes(o)
                      }
                      onChange={(e) =>
                        change(
                          f.type === "radio"
                            ? o
                            : e.target.checked
                              ? [...(Array.isArray(v) ? v : []), o]
                              : (Array.isArray(v) ? v : []).filter(
                                  (x) => x !== o,
                                ),
                        )
                      }
                    />
                    {o}
                  </label>
                ))}
              </fieldset>
            ) : (
              <Input
                {...common}
                type={f.type === "phone" ? "tel" : f.type}
                value={String(v ?? "")}
                min={f.validation?.min}
                max={f.validation?.max}
                minLength={f.validation?.minLength}
                maxLength={f.validation?.maxLength}
                onChange={(e) => change(e.target.value)}
              />
            )}
            <p id={`${id}-help`} className="text-xs text-muted-foreground">
              {f.helpText}
            </p>
            {error && (
              <p
                id={`${id}-error`}
                role="alert"
                className="text-xs text-destructive"
              >
                {error}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
