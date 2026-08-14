import { useEffect, useRef, useState } from "react";
import { PenTool, Upload, Trash2, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { adminListUsers, type PublicUser } from "@/lib/auth-api";

type SignatureRow = {
  id: number;
  userId: number;
  originalName: string;
  createdAt: string;
  firstName: string;
  lastName: string;
  department: string | null;
  companyType: string;
};

export default function SignatureDepository() {
  const { toast } = useToast();
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [signatures, setSignatures] = useState<SignatureRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploadingFor, setUploadingFor] = useState<number | null>(null);
  const fileInputs = useRef<Record<number, HTMLInputElement | null>>({});

  async function load() {
    setLoading(true);
    try {
      const [userList, sigRes] = await Promise.all([
        adminListUsers("approved"),
        fetch("/api/admin/signatures"),
      ]);
      setUsers(userList);
      setSignatures(sigRes.ok ? await sigRes.json() : []);
    } catch {
      toast({
        title: "Failed to load signature depository",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const sigByUserId = new Map(signatures.map((s) => [s.userId, s]));

  async function handleUpload(userId: number, file: File) {
    setUploadingFor(userId);
    try {
      const form = new FormData();
      form.append("userId", String(userId));
      form.append("signature", file);
      const res = await fetch("/api/admin/signatures", {
        method: "POST",
        body: form,
      });
      if (!res.ok) throw new Error("Upload failed");
      toast({ title: "Signature uploaded" });
      load();
    } catch {
      toast({ title: "Failed to upload signature", variant: "destructive" });
    } finally {
      setUploadingFor(null);
    }
  }

  async function handleDelete(sigId: number, name: string) {
    if (
      !confirm(
        `Remove ${name}'s signature? They'll need it re-uploaded before it can be used again.`,
      )
    )
      return;
    try {
      await fetch(`/api/admin/signatures/${sigId}`, { method: "DELETE" });
      toast({ title: "Signature removed" });
      load();
    } catch {
      toast({ title: "Failed to remove signature", variant: "destructive" });
    }
  }

  const withSignature = users.filter((u) => sigByUserId.has(u.id));
  const withoutSignature = users.filter((u) => !sigByUserId.has(u.id));

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-5">
      <div>
        <h1 className="text-lg font-bold flex items-center gap-2">
          <PenTool className="w-5 h-5 text-primary" />
          Signature Depository
        </h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          Upload each person's signature here — used later to automatically
          place signatures on SRF documents (Quotation, CWC, Invoice) instead of
          a single fixed image.
        </p>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <div className="space-y-6">
          {withoutSignature.length > 0 && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                Missing Signature ({withoutSignature.length})
              </p>
              <div className="space-y-2">
                {withoutSignature.map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between bg-card border border-border rounded-lg px-4 py-2.5"
                  >
                    <div>
                      <p className="text-sm font-medium">
                        {u.firstName} {u.lastName}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {u.companyType === "lenog"
                          ? `Lenog Sdn Bhd — ${u.department}`
                          : u.companyName}
                      </p>
                    </div>
                    <div>
                      <input
                        ref={(el) => {
                          fileInputs.current[u.id] = el;
                        }}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleUpload(u.id, file);
                          e.target.value = "";
                        }}
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        className="gap-1.5"
                        disabled={uploadingFor === u.id}
                        onClick={() => fileInputs.current[u.id]?.click()}
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {uploadingFor === u.id ? "Uploading…" : "Upload"}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
              On File ({withSignature.length})
            </p>
            {withSignature.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No signatures uploaded yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {withSignature.map((u) => {
                  const sig = sigByUserId.get(u.id)!;
                  return (
                    <div
                      key={u.id}
                      className="bg-card border border-border rounded-lg p-3 flex items-center gap-3"
                    >
                      <div className="w-24 h-14 shrink-0 border border-border rounded bg-white flex items-center justify-center overflow-hidden">
                        <img
                          src={`/api/signatures/user/${u.id}/file`}
                          alt={`${u.firstName} ${u.lastName}'s signature`}
                          className="max-w-full max-h-full object-contain"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate flex items-center gap-1.5">
                          <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          {u.firstName} {u.lastName}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">
                          {u.companyType === "lenog"
                            ? u.department
                            : u.companyName}
                        </p>
                      </div>
                      <div className="flex flex-col gap-1 shrink-0">
                        <input
                          ref={(el) => {
                          fileInputs.current[u.id] = el;
                        }}
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) handleUpload(u.id, file);
                            e.target.value = "";
                          }}
                        />
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs"
                          disabled={uploadingFor === u.id}
                          onClick={() => fileInputs.current[u.id]?.click()}
                        >
                          Replace
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs text-destructive hover:text-destructive"
                          onClick={() =>
                            handleDelete(sig.id, `${u.firstName} ${u.lastName}`)
                          }
                        >
                          <Trash2 className="w-3 h-3 mr-1" /> Remove
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
