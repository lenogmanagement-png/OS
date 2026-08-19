import { useEffect, useMemo, useRef, useState } from "react";
import { IdCard, Search, Save, X, PenTool, RefreshCw, Upload, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  adminListProfiles,
  adminUpdateProfile,
  MODULE_LABELS,
  ROLE_LABELS,
  type AccountProfile,
} from "@/lib/account-api";

/**
 * Admin submodule for account profiles.
 *
 * This page owns the particulars a person cannot set for themselves —
 * alternative email, position and reporting manager. It deliberately does
 * not duplicate the Users page: approving accounts, roles and module grants
 * are access-control decisions and stay there. The permission list and
 * provenance shown here are read-only mirrors of what those pages produce.
 */

// "Not set" as a sentinel, because Radix Select treats "" as no-value and
// would leave the trigger blank instead of showing the placeholder choice.
const NO_MANAGER = "none";

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-MY", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * A person's signature, managed in place.
 *
 * This was its own admin page (Signature Depository) until it folded in
 * here: it listed the same approved accounts this table already lists, only
 * to answer "does this person have a signature". Keeping it beside the rest
 * of their particulars means one list to keep in sync instead of two. The
 * endpoints are unchanged — /api/admin/signatures still does the work.
 */
function SignatureCell({
  profile,
  busy,
  onUpload,
  onRemove,
}: {
  profile: AccountProfile;
  busy: boolean;
  onUpload: (file: File) => void;
  onRemove: () => void;
}) {
  const input = useRef<HTMLInputElement | null>(null);
  return (
    <div className="flex items-center gap-2">
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onUpload(file);
          e.target.value = "";
        }}
      />
      {profile.signature ? (
        <>
          <span
            className="w-16 h-8 shrink-0 border border-border rounded bg-white flex items-center justify-center overflow-hidden"
            title={profile.signature.originalName}
          >
            <img
              src={`/api/signatures/user/${profile.id}/file`}
              alt={`${profile.firstName} ${profile.lastName}'s signature`}
              className="max-w-full max-h-full object-contain"
            />
          </span>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-1.5 text-[11px]"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            Replace
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-1.5 text-[11px] text-destructive hover:text-destructive"
            disabled={busy}
            onClick={onRemove}
            title="Remove signature"
          >
            <Trash2 className="w-3 h-3" />
          </Button>
        </>
      ) : (
        <Button
          size="sm"
          variant="outline"
          className="h-7 gap-1.5 text-[11px]"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          <Upload className="w-3 h-3" />
          {busy ? "Uploading…" : "Upload"}
        </Button>
      )}
    </div>
  );
}

export default function AdminAccountProfiles() {
  const [profiles, setProfiles] = useState<AccountProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<AccountProfile | null>(null);
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();

  // Draft state for the edit dialog.
  const [altEmail, setAltEmail] = useState("");
  const [position, setPosition] = useState("");
  const [managerId, setManagerId] = useState<string>(NO_MANAGER);
  const [signatureBusyFor, setSignatureBusyFor] = useState<number | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      setProfiles(await adminListProfiles());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load profiles");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function openEditor(p: AccountProfile) {
    setEditing(p);
    setAltEmail(p.alternativeEmail ?? "");
    setPosition(p.position ?? "");
    setManagerId(
      p.reportingManager ? String(p.reportingManager.id) : NO_MANAGER,
    );
  }

  async function save() {
    if (!editing) return;
    setSaving(true);
    try {
      const updated = await adminUpdateProfile(editing.id, {
        alternativeEmail: altEmail.trim() || null,
        position: position.trim() || null,
        reportingManagerId: managerId === NO_MANAGER ? null : Number(managerId),
      });
      // Patch in place rather than refetching the whole list — the row keeps
      // its position while the admin works down the page.
      setProfiles((prev) =>
        prev.map((p) => (p.id === updated.id ? updated : p)),
      );
      setEditing(null);
      toast({ title: "Profile updated" });
    } catch (e) {
      toast({
        title: "Could not save",
        description: e instanceof Error ? e.message : undefined,
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter((p) =>
      [
        p.firstName,
        p.lastName,
        p.email,
        p.alternativeEmail,
        p.position,
        p.department,
        p.reportingManager?.name,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q)),
    );
  }, [profiles, query]);

  // Anyone can be a manager, except the person being edited (the server
  // rejects self-reference too).
  const managerOptions = useMemo(
    () =>
      profiles
        .filter((p) => p.id !== editing?.id)
        .map((p) => ({
          id: p.id,
          label: `${p.firstName} ${p.lastName}${p.position ? ` — ${p.position}` : ""}`,
        })),
    [profiles, editing],
  );

  async function uploadSignature(userId: number, file: File) {
    setSignatureBusyFor(userId);
    try {
      const form = new FormData();
      form.append("userId", String(userId));
      form.append("signature", file);
      const res = await fetch("/api/admin/signatures", { method: "POST", body: form });
      if (!res.ok) throw new Error("Upload failed");
      toast({ title: "Signature uploaded" });
      await load();
    } catch {
      toast({ title: "Failed to upload signature", variant: "destructive" });
    } finally {
      setSignatureBusyFor(null);
    }
  }

  async function removeSignature(userId: number, signatureId: number, name: string) {
    if (
      !confirm(
        `Remove ${name}'s signature? They'll need it re-uploaded before it can be used again.`,
      )
    )
      return;
    setSignatureBusyFor(userId);
    try {
      const res = await fetch(`/api/admin/signatures/${signatureId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed");
      toast({ title: "Signature removed" });
      await load();
    } catch {
      toast({ title: "Failed to remove signature", variant: "destructive" });
    } finally {
      setSignatureBusyFor(null);
    }
  }

  const incomplete = profiles.filter(
    (p) => !p.position || !p.reportingManager,
  ).length;

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold flex items-center gap-2">
            <IdCard className="w-5 h-5 text-primary" />
            Account Profiles
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Fill in each person's particulars. They see these on their own
            account profile page but cannot edit them.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={load} className="gap-1.5">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </Button>
      </div>

      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, email, position, manager…"
            className="pl-9 h-9 text-sm"
          />
        </div>
        {!loading && incomplete > 0 && (
          <p className="text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">{incomplete}</span>{" "}
            of {profiles.length} still missing a position or reporting manager.
          </p>
        )}
      </div>

      {error ? (
        <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      ) : loading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : (
        <div className="bg-card border border-border rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50">
                <tr>
                  {[
                    "Name",
                    "Email",
                    "Alternative Email",
                    "Position",
                    "Reporting Manager",
                    "Permissions",
                    "Signature",
                    "Created",
                    "",
                  ].map((h) => (
                    <th
                      key={h}
                      className="px-3 py-2 text-left text-xs font-medium text-muted-foreground whitespace-nowrap"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => (
                  <tr
                    key={p.id}
                    className="border-t border-border hover:bg-muted/30"
                  >
                    <td className="px-3 py-2 whitespace-nowrap">
                      <div className="font-medium">
                        {p.firstName} {p.lastName}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {ROLE_LABELS[p.role]}
                        {p.department ? ` · ${p.department}` : ""}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-xs">{p.email}</td>
                    <td className="px-3 py-2 text-xs">
                      {p.alternativeEmail || (
                        <span className="text-muted-foreground italic">
                          Not set
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {p.position || (
                        <span className="text-muted-foreground italic">
                          Not set
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {p.reportingManager?.name || (
                        <span className="text-muted-foreground italic">
                          Not set
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {p.moduleAccess == null ? (
                        <Badge variant="outline" className="text-[10px]">
                          Full access
                        </Badge>
                      ) : (
                        <div className="flex flex-wrap gap-1 max-w-[220px]">
                          {p.effectiveModules.length === 0 ? (
                            <span className="text-[11px] text-muted-foreground italic">
                              None
                            </span>
                          ) : (
                            p.effectiveModules.map((m) => (
                              <Badge
                                key={m}
                                variant="secondary"
                                className="text-[10px]"
                              >
                                {MODULE_LABELS[m]}
                              </Badge>
                            ))
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <SignatureCell
                        profile={p}
                        busy={signatureBusyFor === p.id}
                        onUpload={(file) => uploadSignature(p.id, file)}
                        onRemove={() =>
                          p.signature &&
                          removeSignature(
                            p.id,
                            p.signature.id,
                            `${p.firstName} ${p.lastName}`,
                          )
                        }
                      />
                    </td>
                    <td className="px-3 py-2 text-xs whitespace-nowrap">
                      <div>{fmtDate(p.createdAt)}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {p.createdBy?.name ?? "Self-registered"}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openEditor(p)}
                      >
                        Edit
                      </Button>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-3 py-8 text-center text-sm text-muted-foreground"
                    >
                      No accounts match "{query}".
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing ? `${editing.firstName} ${editing.lastName}` : ""}
            </DialogTitle>
            <DialogDescription>
              {editing?.email} · Role and module access are set on the Users
              page, not here.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="alt-email" className="text-xs">
                Alternative Email
              </Label>
              <Input
                id="alt-email"
                type="email"
                value={altEmail}
                onChange={(e) => setAltEmail(e.target.value)}
                placeholder="secondary@example.com"
                className="h-9 text-sm"
              />
              <p className="text-[11px] text-muted-foreground">
                Contact address only — sign-in always uses {editing?.email}.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="position" className="text-xs">
                Position
              </Label>
              <Input
                id="position"
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                placeholder="e.g. Project Engineer"
                className="h-9 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Reporting Manager</Label>
              <Select value={managerId} onValueChange={setManagerId}>
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_MANAGER}>Not set</SelectItem>
                  {managerOptions.map((m) => (
                    <SelectItem key={m.id} value={String(m.id)}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {editing && (
              <div className="text-[11px] text-muted-foreground border-t pt-3 space-y-0.5">
                <div>
                  Created {fmtDate(editing.createdAt)} ·{" "}
                  {editing.createdBy?.name ?? "Self-registered"}
                </div>
                <div>
                  Last updated{" "}
                  {new Date(editing.updatedAt).toLocaleString("en-MY")} ·{" "}
                  {editing.updatedBy?.name ?? "no admin changes yet"}
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => setEditing(null)}
              disabled={saving}
              className="gap-1.5"
            >
              <X className="w-3.5 h-3.5" /> Cancel
            </Button>
            <Button onClick={save} disabled={saving} className="gap-1.5">
              <Save className="w-3.5 h-3.5" />
              {saving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
