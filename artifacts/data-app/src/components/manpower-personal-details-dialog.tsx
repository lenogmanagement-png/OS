import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Loader2, Save, User } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

type PersonalDetails = Record<string, string | number | null>;

const EMPTY: PersonalDetails = {
  fullName: "",
  icPassportNo: "",
  currentAddress: "",
  telephoneNumber: "",
  dateOfBirth: "",
  placeOfBirth: "",
  emailAddress: "",
  epfAccountNo: "",
  sex: "",
  socsoNo: "",
  maritalStatus: "",
  incomeTaxNo: "",
  race: "",
  ogspNo: "",
  cidbNo: "",
  religion: "",
  nationality: "",
  bankAccNumber: "",
  bankAccName: "",
  educationDetails: "",
  heightCm: "",
  weightKg: "",
  emergency1Name: "",
  emergency1Address: "",
  emergency1Relationship: "",
  emergency1Telephone: "",
  emergency2Name: "",
  emergency2Address: "",
  emergency2Relationship: "",
  emergency2Telephone: "",
};

// Malaysian IC format is YYMMDD-PB-###G — the first 6 digits are the date
// of birth. There's no century digit, so the standard convention is used:
// if the 2-digit year is less than or equal to the current 2-digit year,
// assume 2000s; otherwise assume 1900s (e.g. in 2026, "05" -> 2005, but
// "95" -> 1995, since 95 > 26). Returns null for anything that isn't a
// recognizable IC (e.g. a passport number), rather than guessing.
function calculateAgeFromIC(ic: string | null | undefined): number | null {
  if (!ic) return null;
  const digits = ic.replace(/[^0-9]/g, "");
  if (digits.length < 6) return null;
  const yy = parseInt(digits.slice(0, 2), 10);
  const mm = parseInt(digits.slice(2, 4), 10);
  const dd = parseInt(digits.slice(4, 6), 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const now = new Date();
  const currentYY = now.getFullYear() % 100;
  const century = yy <= currentYY ? 2000 : 1900;
  const birthDate = new Date(century + yy, mm - 1, dd);
  if (isNaN(birthDate.getTime())) return null;
  let age = now.getFullYear() - birthDate.getFullYear();
  const hadBirthdayThisYear =
    now.getMonth() > birthDate.getMonth() ||
    (now.getMonth() === birthDate.getMonth() &&
      now.getDate() >= birthDate.getDate());
  if (!hadBirthdayThisYear) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

function Field({
  label,
  children,
  col2,
}: {
  label: string;
  children: React.ReactNode;
  col2?: boolean;
}) {
  return (
    <div className={col2 ? "sm:col-span-2" : ""}>
      <Label className="text-xs text-muted-foreground mb-1 block">
        {label}
      </Label>
      {children}
    </div>
  );
}

export function ManpowerPersonalDetailsDialog({
  manpowerId,
  manpowerName,
  open,
  onOpenChange,
}: {
  manpowerId: number | null;
  manpowerName?: string | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { toast } = useToast();
  const [form, setForm] = useState<PersonalDetails>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !manpowerId) return;
    setLoading(true);
    fetch(`/api/manpower/${manpowerId}/personal-details`)
      .then((r) => r.json())
      .then((d) => setForm({ ...EMPTY, ...d }))
      .catch(() =>
        toast({
          title: "Failed to load personal details",
          variant: "destructive",
        }),
      )
      .finally(() => setLoading(false));
  }, [open, manpowerId]);

  function set(key: string, value: string) {
    setForm((p) => ({ ...p, [key]: value }));
  }

  async function handleSave() {
    if (!manpowerId) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/manpower/${manpowerId}/personal-details`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!res.ok) throw new Error("Failed to save");
      toast({ title: "Personal details saved" });
      onOpenChange(false);
    } catch {
      toast({
        title: "Failed to save personal details",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  }

  const age = calculateAgeFromIC(form.icPassportNo as string);
  const inputCls = "h-9 text-sm";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <User className="w-5 h-5 text-primary" />
            Personal Details{manpowerName ? ` — ${manpowerName}` : ""}
          </DialogTitle>
          <DialogDescription>
            HR and personal information for this manpower entry.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="py-10 flex items-center justify-center text-muted-foreground text-sm gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading…
          </div>
        ) : (
          <div className="space-y-5">
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                Identity
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Full Name">
                  <Input
                    className={inputCls}
                    value={(form.fullName as string) ?? ""}
                    onChange={(e) => set("fullName", e.target.value)}
                  />
                </Field>
                <Field label="IC / Passport No">
                  <Input
                    className={inputCls}
                    value={(form.icPassportNo as string) ?? ""}
                    onChange={(e) => set("icPassportNo", e.target.value)}
                    placeholder="e.g. 900101-14-5678"
                  />
                  <p className="text-[11px] text-muted-foreground mt-1">
                    Age{" "}
                    {age != null
                      ? `— ${age} years old`
                      : "— enter a valid Malaysian IC to auto-calculate"}
                  </p>
                </Field>
                <Field label="Date of Birth">
                  <Input
                    className={inputCls}
                    type="date"
                    value={(form.dateOfBirth as string) ?? ""}
                    onChange={(e) => set("dateOfBirth", e.target.value)}
                  />
                </Field>
                <Field label="Place of Birth">
                  <Input
                    className={inputCls}
                    value={(form.placeOfBirth as string) ?? ""}
                    onChange={(e) => set("placeOfBirth", e.target.value)}
                  />
                </Field>
                <Field label="Sex">
                  <Select
                    value={(form.sex as string) ?? ""}
                    onValueChange={(v) => set("sex", v)}
                  >
                    <SelectTrigger className={inputCls}>
                      <SelectValue placeholder="Select" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Male">Male</SelectItem>
                      <SelectItem value="Female">Female</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Marital Status">
                  <Select
                    value={(form.maritalStatus as string) ?? ""}
                    onValueChange={(v) => set("maritalStatus", v)}
                  >
                    <SelectTrigger className={inputCls}>
                      <SelectValue placeholder="Select" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Single">Single</SelectItem>
                      <SelectItem value="Married">Married</SelectItem>
                      <SelectItem value="Divorced">Divorced</SelectItem>
                      <SelectItem value="Widowed">Widowed</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Race">
                  <Input
                    className={inputCls}
                    value={(form.race as string) ?? ""}
                    onChange={(e) => set("race", e.target.value)}
                  />
                </Field>
                <Field label="Religion">
                  <Input
                    className={inputCls}
                    value={(form.religion as string) ?? ""}
                    onChange={(e) => set("religion", e.target.value)}
                  />
                </Field>
                <Field label="Nationality">
                  <Input
                    className={inputCls}
                    value={(form.nationality as string) ?? ""}
                    onChange={(e) => set("nationality", e.target.value)}
                  />
                </Field>
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                Contact
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label={form.phoneFromHrms ? "Telephone Number (from HRMS)" : "Telephone Number"}>
                  {/* On a worker linked to HRMS the phone is HRMS's; the
                      server keeps it whatever is sent. */}
                  <Input
                    className={inputCls}
                    value={(form.telephoneNumber as string) ?? ""}
                    onChange={(e) => set("telephoneNumber", e.target.value)}
                    readOnly={!!form.phoneFromHrms}
                    title={form.phoneFromHrms ? "Comes from HRMS (External Manpower Database). Change it there." : undefined}
                  />
                </Field>
                <Field label="Email Address">
                  <Input
                    className={inputCls}
                    type="email"
                    value={(form.emailAddress as string) ?? ""}
                    onChange={(e) => set("emailAddress", e.target.value)}
                  />
                </Field>
                <Field label="Current Address" col2>
                  <Textarea
                    className="text-sm resize-none"
                    rows={2}
                    value={(form.currentAddress as string) ?? ""}
                    onChange={(e) => set("currentAddress", e.target.value)}
                  />
                </Field>
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                Statutory & Registration Numbers
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="EPF Account No">
                  <Input
                    className={inputCls}
                    value={(form.epfAccountNo as string) ?? ""}
                    onChange={(e) => set("epfAccountNo", e.target.value)}
                  />
                </Field>
                <Field label="SOCSO No">
                  <Input
                    className={inputCls}
                    value={(form.socsoNo as string) ?? ""}
                    onChange={(e) => set("socsoNo", e.target.value)}
                  />
                </Field>
                <Field label="Income Tax No">
                  <Input
                    className={inputCls}
                    value={(form.incomeTaxNo as string) ?? ""}
                    onChange={(e) => set("incomeTaxNo", e.target.value)}
                  />
                </Field>
                <Field label="OGSP No">
                  <Input
                    className={inputCls}
                    value={(form.ogspNo as string) ?? ""}
                    onChange={(e) => set("ogspNo", e.target.value)}
                  />
                </Field>
                <Field label="CIDB No">
                  <Input
                    className={inputCls}
                    value={(form.cidbNo as string) ?? ""}
                    onChange={(e) => set("cidbNo", e.target.value)}
                  />
                </Field>
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                Bank & Physical
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Bank Account Number">
                  <Input
                    className={inputCls}
                    value={(form.bankAccNumber as string) ?? ""}
                    onChange={(e) => set("bankAccNumber", e.target.value)}
                  />
                </Field>
                <Field label="Bank Account Name">
                  <Input
                    className={inputCls}
                    value={(form.bankAccName as string) ?? ""}
                    onChange={(e) => set("bankAccName", e.target.value)}
                  />
                </Field>
                <Field label="Height (cm)">
                  <Input
                    className={inputCls}
                    type="number"
                    step="0.1"
                    value={(form.heightCm as string) ?? ""}
                    onChange={(e) => set("heightCm", e.target.value)}
                  />
                </Field>
                <Field label="Weight (kg)">
                  <Input
                    className={inputCls}
                    type="number"
                    step="0.1"
                    value={(form.weightKg as string) ?? ""}
                    onChange={(e) => set("weightKg", e.target.value)}
                  />
                </Field>
                <Field label="Education Details" col2>
                  <Textarea
                    className="text-sm resize-none"
                    rows={2}
                    value={(form.educationDetails as string) ?? ""}
                    onChange={(e) => set("educationDetails", e.target.value)}
                  />
                </Field>
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                Emergency Contact 1
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Name">
                  <Input
                    className={inputCls}
                    value={(form.emergency1Name as string) ?? ""}
                    onChange={(e) => set("emergency1Name", e.target.value)}
                  />
                </Field>
                <Field label="Relationship">
                  <Input
                    className={inputCls}
                    value={(form.emergency1Relationship as string) ?? ""}
                    onChange={(e) =>
                      set("emergency1Relationship", e.target.value)
                    }
                  />
                </Field>
                <Field label="Telephone Number  (2 lines)" col2>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      className={inputCls}
                      placeholder="Primary"
                      value={
                        ((form.emergency1Telephone as string) ?? "").split(
                          "  ",
                        )[0] ?? ""
                      }
                      onChange={(e) => {
                        const second =
                          ((form.emergency1Telephone as string) ?? "").split(
                            "  ",
                          )[1] ?? "";
                        set(
                          "emergency1Telephone",
                          `${e.target.value}  ${second}`,
                        );
                      }}
                    />
                    <Input
                      className={inputCls}
                      placeholder="Alternate"
                      value={
                        ((form.emergency1Telephone as string) ?? "").split(
                          "  ",
                        )[1] ?? ""
                      }
                      onChange={(e) => {
                        const first =
                          ((form.emergency1Telephone as string) ?? "").split(
                            "  ",
                          )[0] ?? "";
                        set(
                          "emergency1Telephone",
                          `${first}  ${e.target.value}`,
                        );
                      }}
                    />
                  </div>
                </Field>
                <Field label="Address" col2>
                  <Textarea
                    className="text-sm resize-none"
                    rows={2}
                    value={(form.emergency1Address as string) ?? ""}
                    onChange={(e) => set("emergency1Address", e.target.value)}
                  />
                </Field>
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                Emergency Contact 2
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Name">
                  <Input
                    className={inputCls}
                    value={(form.emergency2Name as string) ?? ""}
                    onChange={(e) => set("emergency2Name", e.target.value)}
                  />
                </Field>
                <Field label="Relationship">
                  <Input
                    className={inputCls}
                    value={(form.emergency2Relationship as string) ?? ""}
                    onChange={(e) =>
                      set("emergency2Relationship", e.target.value)
                    }
                  />
                </Field>
                <Field label="Telephone Number  (2 lines)" col2>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      className={inputCls}
                      placeholder="Primary"
                      value={
                        ((form.emergency2Telephone as string) ?? "").split(
                          "  ",
                        )[0] ?? ""
                      }
                      onChange={(e) => {
                        const second =
                          ((form.emergency2Telephone as string) ?? "").split(
                            "  ",
                          )[1] ?? "";
                        set(
                          "emergency2Telephone",
                          `${e.target.value}  ${second}`,
                        );
                      }}
                    />
                    <Input
                      className={inputCls}
                      placeholder="Alternate"
                      value={
                        ((form.emergency2Telephone as string) ?? "").split(
                          "  ",
                        )[1] ?? ""
                      }
                      onChange={(e) => {
                        const first =
                          ((form.emergency2Telephone as string) ?? "").split(
                            "  ",
                          )[0] ?? "";
                        set(
                          "emergency2Telephone",
                          `${first}  ${e.target.value}`,
                        );
                      }}
                    />
                  </div>
                </Field>
                <Field label="Address" col2>
                  <Textarea
                    className="text-sm resize-none"
                    rows={2}
                    value={(form.emergency2Address as string) ?? ""}
                    onChange={(e) => set("emergency2Address", e.target.value)}
                  />
                </Field>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="gap-2"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                {saving ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
