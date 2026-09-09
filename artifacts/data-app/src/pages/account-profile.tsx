import { useEffect, useRef, useState } from "react";
import {
  UserCircle,
  Mail,
  Building2,
  ShieldCheck,
  PenTool,
  Upload,
  Trash2,
  Info,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  fetchMyProfile,
  uploadMySignature,
  deleteMySignature,
  MODULE_LABELS,
  ROLE_LABELS,
  type AccountProfile,
  type NamedRef,
} from "@/lib/account-api";

function fmtDateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-MY", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** One label/value row. Anything unset reads as "Not set", never as blank. */
function Field({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | null | undefined;
  hint?: string;
}) {
  return (
    <div className="py-2.5 border-b border-border/60 last:border-0">
      <dt className="text-[11px] uppercase tracking-wider text-muted-foreground">
        {label}
      </dt>
      <dd className="text-sm mt-0.5">
        {value ? (
          value
        ) : (
          <span className="text-muted-foreground italic">Not set</span>
        )}
      </dd>
      {hint && <p className="text-[11px] text-muted-foreground mt-0.5">{hint}</p>}
    </div>
  );
}

function Card({
  title,
  icon: Icon,
  children,
  footer,
}: {
  title: string;
  icon: typeof UserCircle;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 border-b bg-muted/30 flex items-center gap-2">
        <Icon className="w-4 h-4 text-primary" />
        <h2 className="text-sm font-semibold">{title}</h2>
      </div>
      <div className="px-4 py-1">{children}</div>
      {footer && <div className="px-4 py-3 border-t bg-muted/20">{footer}</div>}
    </div>
  );
}

const refName = (r: NamedRef) => r?.name ?? null;

export default function AccountProfilePage() {
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Bumped after every upload so the <img> refetches instead of showing the
  // browser-cached copy of the signature that was just replaced.
  const [imgVersion, setImgVersion] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  async function load() {
    setLoading(true);
    setError(null);
    try {
      setProfile(await fetchMyProfile());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your profile");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleUpload(file: File) {
    // Checked here as well as on the server so the common mistake gets an
    // instant answer instead of a round trip.
    if (file.type !== "image/png" || !file.name.toLowerCase().endsWith(".png")) {
      toast({
        title: "PNG files only",
        description:
          "Your signature has to be a .png image — a transparent background is what lets it sit on generated documents.",
        variant: "destructive",
      });
      return;
    }
    setBusy(true);
    try {
      await uploadMySignature(file);
      setImgVersion((v) => v + 1);
      await load();
      toast({ title: "Signature updated" });
    } catch (e) {
      toast({
        title: "Upload failed",
        description: e instanceof Error ? e.message : undefined,
        variant: "destructive",
      });
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function handleDelete() {
    setBusy(true);
    try {
      await deleteMySignature();
      setImgVersion((v) => v + 1);
      await load();
      toast({ title: "Signature removed" });
    } catch (e) {
      toast({
        title: "Could not remove signature",
        description: e instanceof Error ? e.message : undefined,
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="p-6 max-w-5xl mx-auto space-y-4">
        <Skeleton className="h-8 w-64" />
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-48 w-full" />
        ))}
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="p-6 max-w-5xl mx-auto">
        <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-sm text-red-800">
          {error ?? "Profile unavailable"}
        </div>
      </div>
    );
  }

  const p = profile;
  const fullName = `${p.firstName} ${p.lastName}`;
  const unmanaged = p.moduleAccess == null;

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-5">
      <div className="flex items-start gap-3">
        <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
          <UserCircle className="w-7 h-7 text-primary" />
        </div>
        <div className="min-w-0">
          <h1 className="text-lg font-bold truncate">{fullName}</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            {p.position || "No position on file"}
            {p.department ? ` · ${p.department}` : ""}
            {p.subDepartment ? ` (${p.subDepartment})` : ""}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2 shrink-0">
          <Badge variant="outline" className="text-[10px]">
            {ROLE_LABELS[p.role]}
          </Badge>
          <Badge
            variant={p.status === "approved" ? "default" : "outline"}
            className="text-[10px] capitalize"
          >
            {p.status}
          </Badge>
        </div>
      </div>

      {/* These are maintained by a super admin, so say so once rather than
          putting a disabled input next to every value. */}
      <div className="flex items-start gap-2 bg-muted/40 border border-border rounded-lg px-4 py-2.5 text-xs text-muted-foreground">
        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
        <p>
          These details are maintained by a super admin. If something is wrong
          or missing, ask them to update it — your signature is the one thing
          you set yourself.
        </p>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <Card title="Contact" icon={Mail}>
          <dl>
            <Field label="Name" value={fullName} />
            <Field label="Email" value={p.email} />
            <Field label="Alternative Email" value={p.alternativeEmail} />
            <Field label="Phone" value={p.phone} />
          </dl>
        </Card>

        <Card title="Organisation" icon={Building2}>
          <dl>
            <Field label="Position" value={p.position} />
            <Field
              label="Company"
              value={
                p.companyType === "lenog" ? "Lenog" : p.companyName || "Other"
              }
            />
            <Field
              label="Department"
              value={
                p.department
                  ? p.subDepartment
                    ? `${p.department} — ${p.subDepartment}`
                    : p.department
                  : null
              }
            />
            <Field
              label="Reporting Manager"
              value={refName(p.reportingManager)}
            />
          </dl>
        </Card>

        <Card title="Permission List" icon={ShieldCheck}>
          <div className="py-3">
            {unmanaged ? (
              <p className="text-xs text-muted-foreground">
                Full access — this account has not had its modules restricted,
                so every module is available.
              </p>
            ) : p.effectiveModules.length === 0 ? (
              <p className="text-xs text-muted-foreground italic">
                No modules granted.
              </p>
            ) : null}
            {p.effectiveModules.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-1">
                {p.effectiveModules.map((m) => (
                  <Badge key={m} variant="secondary" className="text-[11px]">
                    {MODULE_LABELS[m]}
                  </Badge>
                ))}
              </div>
            )}
            <p className="text-[11px] text-muted-foreground mt-3">
              Role: {ROLE_LABELS[p.role]}
              {p.role === "super_admin" &&
                " — super admins hold every module regardless of grants."}
              {p.role === "hr_super_admin" &&
                " — HR super admins always hold HRMS and can see salary bands."}
              {p.role === "hse_super_admin" &&
                " — HSE super admins always hold HSE and can delete HSE records."}
              {p.role === "dc_super_admin" &&
                " — DC super admins always hold Contract Management, with full super admin rights inside it."}
            </p>
          </div>
        </Card>

        <Card
          title="Signature"
          icon={PenTool}
          footer={
            <div className="flex items-center gap-2">
              <input
                ref={fileInput}
                type="file"
                accept="image/png,.png"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleUpload(file);
                }}
              />
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                disabled={busy}
                onClick={() => fileInput.current?.click()}
              >
                <Upload className="w-3.5 h-3.5" />
                {p.signature ? "Replace" : "Upload"} PNG
              </Button>
              {p.signature && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="gap-1.5 text-destructive hover:text-destructive"
                  disabled={busy}
                  onClick={handleDelete}
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove
                </Button>
              )}
            </div>
          }
        >
          <div className="py-3">
            {p.signature ? (
              <>
                <div className="border border-border rounded-lg bg-white p-3 inline-block">
                  <img
                    src={`/api/signatures/user/${p.id}/file?v=${imgVersion}`}
                    alt="Your signature"
                    className="max-h-24 object-contain"
                  />
                </div>
                <dl className="mt-1">
                  <Field label="File" value={p.signature.originalName} />
                  <Field
                    label="Uploaded"
                    value={fmtDateTime(p.signature.uploadedAt)}
                    hint={
                      refName(p.signature.uploadedBy)
                        ? `by ${refName(p.signature.uploadedBy)}`
                        : undefined
                    }
                  />
                </dl>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                No signature on file. Upload a PNG with a transparent
                background — it is placed onto the documents this system
                generates for you.
              </p>
            )}
          </div>
        </Card>
      </div>

      <Card title="Account Record" icon={Info}>
        <dl className="grid sm:grid-cols-2 sm:gap-x-6">
          <Field label="Date Account Created" value={fmtDateTime(p.createdAt)} />
          <Field
            label="Account Created By"
            value={refName(p.createdBy) ?? "Self-registered"}
          />
          <Field label="Last Updated" value={fmtDateTime(p.updatedAt)} />
          <Field
            label="Last Updated By"
            value={refName(p.updatedBy) ?? "No admin changes yet"}
          />
        </dl>
      </Card>
    </div>
  );
}
