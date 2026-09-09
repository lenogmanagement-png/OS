import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Building2, Plus, Pencil, Trash2, Undo2, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { useCanWrite } from "@/components/module-scope";
import {
  listCompanies,
  createCompany,
  updateCompany,
  deleteCompany,
  type Company,
} from "@/lib/companies-api";

const EMPTY = { name: "", code: "", registrationNo: "", sortOrder: "0" };

/**
 * The company register — the legal entities the group operates through.
 *
 * Under System rather than inside HRMS because it is not an HR list. A
 * recruitment request is the first record to name a company, but contracts,
 * offer letters and payroll all belong to one too, and the alternative — each
 * module keeping its own free-text "company" box — is exactly how
 * `contractAttachedTo` ended up impossible to join on. One register, everything
 * points at it by id, and a rename reaches every record at once.
 *
 * Retiring rather than deleting is the rule once a company has been used: the
 * rows that name it are history, and removing it would either fail on the
 * foreign key or orphan them. A company nothing has used yet can still be
 * deleted outright, because a register gets typos on its first day and forcing
 * those to live on as permanently-retired rows is its own mess.
 */
export default function SystemCompaniesPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const canWrite = useCanWrite();

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Company | null>(null);
  const [form, setForm] = useState({ ...EMPTY });

  // Retired entities included: this is the one screen that has to show them,
  // because it is the only place they can be brought back.
  const { data: companies, isLoading, error } = useQuery({
    queryKey: ["companies", "all"],
    queryFn: () => listCompanies(true),
  });

  // Both keys: the pickers on other modules' forms read the active-only list
  // under ["companies"], and a rename or a retirement has to reach them.
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["companies"] });
    qc.invalidateQueries({ queryKey: ["hrms-rrf"] });
  };

  const save = useMutation({
    mutationFn: () => {
      const input = {
        name: form.name.trim(),
        code: form.code.trim() || null,
        registrationNo: form.registrationNo.trim() || null,
        sortOrder: Number(form.sortOrder) || 0,
      };
      return editing
        ? updateCompany(editing.id, input)
        : createCompany(input);
    },
    onSuccess: () => {
      refresh();
      setOpen(false);
      toast({ title: editing ? "Company updated" : "Company registered" });
    },
    onError: (e: Error) =>
      toast({ title: "Could not save", description: e.message, variant: "destructive" }),
  });

  const setActive = useMutation({
    mutationFn: ({ id, active }: { id: number; active: number }) =>
      updateCompany(id, { active }),
    onSuccess: (_r, vars) => {
      refresh();
      toast({
        title: vars.active === 1 ? "Company reinstated" : "Company retired",
        description:
          vars.active === 1
            ? "It is offered again when attaching a company to a new record."
            : "It stays on the records that already name it and drops out of the pickers for new ones.",
      });
    },
    onError: (e: Error) =>
      toast({ title: "Could not save", description: e.message, variant: "destructive" }),
  });

  const remove = useMutation({
    mutationFn: (id: number) => deleteCompany(id),
    onSuccess: () => {
      refresh();
      toast({ title: "Company deleted" });
    },
    // The server refuses with a 409 naming how many records are in the way and
    // pointing at retiring instead, so its message is the useful one here.
    onError: (e: Error) =>
      toast({
        title: "Could not delete",
        description: e.message,
        variant: "destructive",
      }),
  });

  function openNew() {
    setEditing(null);
    setForm({ ...EMPTY });
    setOpen(true);
  }

  function openEdit(c: Company) {
    setEditing(c);
    setForm({
      name: c.name,
      code: c.code ?? "",
      registrationNo: c.registrationNo ?? "",
      sortOrder: String(c.sortOrder ?? 0),
    });
    setOpen(true);
  }

  const rows = companies ?? [];
  const activeCount = rows.filter((c) => c.active === 1).length;

  return (
    <div className="p-6 space-y-5 max-w-[1200px] mx-auto">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <Building2 className="w-5 h-5 text-primary" />
          <h1 className="text-lg font-semibold">Company Register</h1>
          <Badge variant="outline" className="text-[10px]">
            System
          </Badge>
        </div>
        <Button size="sm" className="gap-1.5" onClick={openNew} disabled={!canWrite}>
          <Plus className="w-4 h-4" /> Register Company
        </Button>
      </div>

      <p className="text-xs text-muted-foreground">
        The legal entities the group operates through. Anything that has to say
        which company it belongs to — a recruitment request today — points at
        this list by id rather than storing its own copy of the name, so a
        rename reaches every record at once.
      </p>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs">
          <Info className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
          <p className="text-destructive">
            The register could not be loaded: {error.message}
          </p>
        </div>
      )}

      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>
          {activeCount} active
          {rows.length > activeCount ? `, ${rows.length - activeCount} retired` : ""}
        </span>
      </div>

      <div className="border rounded-lg overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">Company</TableHead>
              <TableHead className="text-xs text-center">Code</TableHead>
              <TableHead className="text-xs">Registration No.</TableHead>
              <TableHead className="text-xs text-right">Order</TableHead>
              <TableHead className="text-xs text-center">Status</TableHead>
              <TableHead className="text-xs w-24"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-xs py-8 text-muted-foreground">
                  Loading…
                </TableCell>
              </TableRow>
            )}
            {!isLoading && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-xs py-8 text-muted-foreground">
                  No companies registered yet. Until one is, the Company
                  dropdown on a recruitment request has nothing to offer.
                </TableCell>
              </TableRow>
            )}
            {rows.map((c) => (
              <TableRow key={c.id} className={c.active === 1 ? "" : "opacity-60"}>
                <TableCell className="text-xs font-medium">{c.name}</TableCell>
                <TableCell className="text-xs text-center font-mono">
                  {c.code || "—"}
                </TableCell>
                <TableCell className="text-xs">{c.registrationNo || "—"}</TableCell>
                <TableCell className="text-xs text-right tabular-nums">
                  {c.sortOrder}
                </TableCell>
                <TableCell className="text-center">
                  {/* Labelled, never colour alone — this is what decides
                      whether the entity is offered on a new record. */}
                  <Badge
                    variant="outline"
                    className={`text-[10px] ${
                      c.active === 1
                        ? "border-emerald-300 text-emerald-700 dark:text-emerald-400"
                        : "text-muted-foreground"
                    }`}
                  >
                    {c.active === 1 ? "Active" : "Retired"}
                  </Badge>
                </TableCell>
                <TableCell>
                  <div className="flex gap-1 justify-end">
                    <button
                      onClick={() => openEdit(c)}
                      disabled={!canWrite}
                      className="text-muted-foreground hover:text-primary transition-colors disabled:opacity-40"
                      title="Edit"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    {c.active === 1 ? (
                      <button
                        onClick={() => {
                          if (
                            confirm(
                              `Retire ${c.name}? It stays on every record that already names it and stops being offered for new ones.`,
                            )
                          )
                            setActive.mutate({ id: c.id, active: 0 });
                        }}
                        disabled={!canWrite}
                        className="text-muted-foreground hover:text-amber-600 transition-colors disabled:opacity-40"
                        title="Retire — keeps it on existing records"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <button
                        onClick={() => setActive.mutate({ id: c.id, active: 1 })}
                        disabled={!canWrite}
                        className="text-muted-foreground hover:text-emerald-600 transition-colors disabled:opacity-40"
                        title="Reinstate"
                      >
                        <Undo2 className="w-3.5 h-3.5 rotate-180" />
                      </button>
                    )}
                    <button
                      onClick={() => {
                        if (
                          confirm(
                            `Delete ${c.name}? This only works while no record names it — otherwise retire it instead.`,
                          )
                        )
                          remove.mutate(c.id);
                      }}
                      disabled={!canWrite}
                      className="text-muted-foreground hover:text-destructive transition-colors disabled:opacity-40"
                      title="Delete — only while unused"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing ? `Edit ${editing.name}` : "Register Company"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Renaming reaches every record that points at this company, because
              they store the link and not the name.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-xs">Registered Name</Label>
              <Input
                className="h-9"
                placeholder="Lenog Engineering Sdn Bhd"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Short Code</Label>
              <Input
                className="h-9"
                placeholder="LENOG"
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
              />
              <p className="text-[10px] text-muted-foreground">
                Used where the legal name will not fit — a table cell, a badge.
                Optional; the name is shown instead.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Registration No.</Label>
              <Input
                className="h-9"
                placeholder="202301012345 (1234567-A)"
                value={form.registrationNo}
                onChange={(e) =>
                  setForm({ ...form, registrationNo: e.target.value })
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Display Order</Label>
              <Input
                type="number"
                className="h-9"
                value={form.sortOrder}
                onChange={(e) => setForm({ ...form, sortOrder: e.target.value })}
              />
              <p className="text-[10px] text-muted-foreground">
                Lower sorts first in every picker. Ties fall back to the name.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!form.name.trim() || save.isPending || !canWrite}
              onClick={() => save.mutate()}
            >
              {editing ? "Save Changes" : "Register"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
