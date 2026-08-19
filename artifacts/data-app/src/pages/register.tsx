import { useState, useEffect } from "react";
import { useLocation, Link } from "wouter";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  registerUser,
  listSubDepartments,
  AuthApiError,
  type CompanyType,
  type Department,
  type SubDepartment,
} from "@/lib/auth-api";

const DEPARTMENTS: Department[] = [
  "Operation",
  "Finance",
  "Project",
  "Sales",
  "Technical",
  "Human Resource",
];

export default function Register() {
  const [, setLocation] = useLocation();

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [companyType, setCompanyType] = useState<CompanyType>("lenog");
  const [department, setDepartment] = useState<Department | "">("");
  const [subDepartments, setSubDepartments] = useState<SubDepartment[]>([]);
  const [subDepartment, setSubDepartment] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setSubDepartment("");
    if (companyType !== "lenog" || !department) {
      setSubDepartments([]);
      return;
    }
    let active = true;
    listSubDepartments(department)
      .then((rows) => {
        if (active) setSubDepartments(rows);
      })
      .catch(() => {
        if (active) setSubDepartments([]);
      });
    return () => {
      active = false;
    };
  }, [companyType, department]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }
    if (companyType === "lenog" && !department) {
      setError("Select a department");
      return;
    }
    if (companyType === "other" && !companyName.trim()) {
      setError("Enter the company you are attached to");
      return;
    }

    setSubmitting(true);
    try {
      await registerUser({
        firstName,
        lastName,
        companyType,
        department:
          companyType === "lenog" ? (department as Department) : undefined,
        subDepartment:
          companyType === "lenog" && subDepartment ? subDepartment : undefined,
        companyName: companyType === "other" ? companyName.trim() : undefined,
        email,
        phone,
        password,
      });
      setLocation("/account-status?status=pending");
    } catch (err) {
      setError(
        err instanceof AuthApiError
          ? err.message
          : "Something went wrong. Try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-muted/30 p-4 py-10">
      <Card className="w-full max-w-lg">
        <CardHeader className="text-center">
          <CardTitle>Request access</CardTitle>
          <CardDescription>
            Your request will be reviewed by a super admin before you can sign
            in.
          </CardDescription>
        </CardHeader>
        <form onSubmit={handleSubmit}>
          <CardContent className="space-y-5">
            {/* 1. Full name, one card */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="firstName">First name</Label>
                <Input
                  id="firstName"
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="lastName">Last name</Label>
                <Input
                  id="lastName"
                  required
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                />
              </div>
            </div>

            {/* 2. Lenog vs other company */}
            <div className="space-y-2">
              <Label>Affiliation</Label>
              <RadioGroup
                value={companyType}
                onValueChange={(v) => setCompanyType(v as CompanyType)}
                className="flex gap-6"
              >
                <div className="flex items-center gap-2">
                  <RadioGroupItem value="lenog" id="aff-lenog" />
                  <Label htmlFor="aff-lenog" className="font-normal">
                    Lenog Sdn Bhd
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <RadioGroupItem value="other" id="aff-other" />
                  <Label htmlFor="aff-other" className="font-normal">
                    Other company (client / manpower)
                  </Label>
                </div>
              </RadioGroup>
            </div>

            {/* 3. Department, Lenog only */}
            {companyType === "lenog" && (
              <div className="space-y-2">
                <Label htmlFor="department">Department</Label>
                <Select
                  value={department}
                  onValueChange={(v) => setDepartment(v as Department)}
                >
                  <SelectTrigger id="department">
                    <SelectValue placeholder="Select department" />
                  </SelectTrigger>
                  <SelectContent>
                    {DEPARTMENTS.map((d) => (
                      <SelectItem key={d} value={d}>
                        {d}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* 3b. Sub-department — only shown when the chosen department has any defined */}
            {companyType === "lenog" &&
              department &&
              subDepartments.length > 0 && (
                <div className="space-y-2">
                  <Label htmlFor="subDepartment">Sub-Department</Label>
                  <Select
                    value={subDepartment}
                    onValueChange={setSubDepartment}
                  >
                    <SelectTrigger id="subDepartment">
                      <SelectValue placeholder="Select sub-department" />
                    </SelectTrigger>
                    <SelectContent>
                      {subDepartments.map((s) => (
                        <SelectItem key={s.id} value={s.name}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

            {/* 4. Company name, other only */}
            {companyType === "other" && (
              <div className="space-y-2">
                <Label htmlFor="companyName">Company attached to</Label>
                <Input
                  id="companyName"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="e.g. ABC Manpower Sdn Bhd"
                />
              </div>
            )}

            {/* 5. Work email */}
            <div className="space-y-2">
              <Label htmlFor="email">Work email address</Label>
              <Input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            {/* 6. Phone number */}
            <div className="space-y-2">
              <Label htmlFor="phone">Phone number</Label>
              <Input
                id="phone"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirmPassword">Confirm password</Label>
                <Input
                  id="confirmPassword"
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
            </div>

            {error && <p className="text-sm text-destructive">{error}</p>}
          </CardContent>
          <CardFooter className="flex flex-col gap-3">
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? "Submitting..." : "Submit request"}
            </Button>
            <p className="text-sm text-muted-foreground">
              Already approved?{" "}
              <Link href="/login" className="underline underline-offset-2">
                Sign in
              </Link>
            </p>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}
