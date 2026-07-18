import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Pencil,
  Trash2,
  Search,
  LayoutList,
  LayoutGrid,
  User,
  Phone,
  Mail,
  Building2,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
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
import {
  listContacts,
  createContact,
  updateContact,
  deleteContact,
  type Contact,
} from "@/lib/contacts-api";

const formSchema = z.object({
  fullName: z.string().min(1, "Full name is required"),
  position: z.string().optional().nullable(),
  phoneNumber: z.string().optional().nullable(),
  email: z
    .string()
    .email("Invalid email")
    .optional()
    .nullable()
    .or(z.literal("")),
  department: z.string().optional().nullable(),
  section: z.string().optional().nullable(),
  claimResponsibility: z.string().optional().nullable(),
});
type FormValues = z.infer<typeof formSchema>;

const EMPTY_FORM: FormValues = {
  fullName: "",
  position: "",
  phoneNumber: "",
  email: "",
  department: "",
  section: "",
  claimResponsibility: "",
};

function toFormValues(c: Contact): FormValues {
  return {
    fullName: c.fullName,
    position: c.position ?? "",
    phoneNumber: c.phoneNumber ?? "",
    email: c.email ?? "",
    department: c.department ?? "",
    section: c.section ?? "",
    claimResponsibility: c.claimResponsibility ?? "",
  };
}

export default function ContactDepository() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"table" | "card">("table");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["contacts", search],
    queryFn: () => listContacts(search),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: EMPTY_FORM,
  });

  const createMutation = useMutation({
    mutationFn: createContact,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["contacts"] });
      toast({ title: "Contact added" });
      setDialogOpen(false);
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to add contact",
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      }),
  });

  const updateMutation = useMutation({
    mutationFn: (v: FormValues & { id: number }) => updateContact(v.id, v),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["contacts"] });
      toast({ title: "Contact updated" });
      setDialogOpen(false);
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to update contact",
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteContact,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["contacts"] });
      toast({ title: "Contact deleted" });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to delete contact",
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      }),
  });

  function openAdd() {
    setEditing(null);
    reset(EMPTY_FORM);
    setDialogOpen(true);
  }
  function openEdit(c: Contact) {
    setEditing(c);
    reset(toFormValues(c));
    setDialogOpen(true);
  }
  function onSubmit(values: FormValues) {
    const payload = {
      ...values,
      email: values.email || null,
      position: values.position || null,
      phoneNumber: values.phoneNumber || null,
      department: values.department || null,
      section: values.section || null,
      claimResponsibility: values.claimResponsibility || null,
    };
    if (editing) updateMutation.mutate({ ...payload, id: editing.id });
    else createMutation.mutate(payload);
  }
  function onDelete(c: Contact) {
    if (!confirm(`Delete ${c.fullName} from the contact depository?`)) return;
    deleteMutation.mutate(c.id);
  }

  const contacts = data ?? [];

  return (
    <div className="p-6 space-y-5 max-w-[1800px] mx-auto">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-lg font-bold">Contact Depository</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Contract focal contact details — name, phone, email, department, and
            section.
          </p>
        </div>
        <Button onClick={openAdd} className="gap-2">
          <Plus className="w-4 h-4" /> Add Contact
        </Button>
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by name, position, phone, email, department, section, claim responsibility…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 pl-8 text-sm"
          />
        </div>
        <div className="flex items-center gap-1 border border-border rounded-lg p-0.5">
          <button
            type="button"
            onClick={() => setView("table")}
            className={`p-1.5 rounded-md transition-colors ${view === "table" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
            title="Table view"
          >
            <LayoutList className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setView("card")}
            className={`p-1.5 rounded-md transition-colors ${view === "card" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
            title="Card view"
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
        </div>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground py-10 text-center">
          Loading…
        </p>
      ) : contacts.length === 0 ? (
        <div className="border border-dashed border-border rounded-xl p-10 text-center">
          <Users className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" />
          <p className="text-sm text-muted-foreground">
            {search
              ? "No contacts match your search."
              : "No contacts yet — add the first focal contact."}
          </p>
        </div>
      ) : view === "table" ? (
        <div className="border border-border rounded-xl overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Full Name</TableHead>
                <TableHead>Position/Title</TableHead>
                <TableHead>Phone Number</TableHead>
                <TableHead>Email Address</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Section</TableHead>
                <TableHead>Claim Responsibility</TableHead>
                <TableHead className="w-20" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {contacts.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.fullName}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {c.position || "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {c.phoneNumber || "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {c.email || "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {c.department || "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {c.section || "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {c.claimResponsibility || "—"}
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1 justify-end">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 w-7 p-0"
                        onClick={() => openEdit(c)}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 w-7 p-0"
                        onClick={() => onDelete(c)}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-red-500" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {contacts.map((c) => (
            <div
              key={c.id}
              className="border border-border rounded-xl p-4 bg-card space-y-2.5 relative group"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <User className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-sm truncate">
                      {c.fullName}
                    </p>
                    {c.position && (
                      <p className="text-[11px] text-primary/80 truncate">
                        {c.position}
                      </p>
                    )}
                    {c.department && (
                      <p className="text-[11px] text-muted-foreground truncate">
                        {c.department}
                        {c.section ? ` · ${c.section}` : ""}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 w-6 p-0"
                    onClick={() => openEdit(c)}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 w-6 p-0"
                    onClick={() => onDelete(c)}
                  >
                    <Trash2 className="w-3.5 h-3.5 text-red-500" />
                  </Button>
                </div>
              </div>
              <div className="space-y-1 text-xs text-muted-foreground pl-0.5">
                {c.phoneNumber && (
                  <p className="flex items-center gap-1.5">
                    <Phone className="w-3 h-3 shrink-0" /> {c.phoneNumber}
                  </p>
                )}
                {c.email && (
                  <p className="flex items-center gap-1.5 truncate">
                    <Mail className="w-3 h-3 shrink-0" /> {c.email}
                  </p>
                )}
                {c.claimResponsibility && (
                  <p className="flex items-center gap-1.5 truncate">
                    <Building2 className="w-3 h-3 shrink-0" /> Claims:{" "}
                    {c.claimResponsibility}
                  </p>
                )}
                {!c.phoneNumber &&
                  !c.email &&
                  !c.department &&
                  !c.claimResponsibility && (
                    <p className="flex items-center gap-1.5 italic">
                      <Building2 className="w-3 h-3 shrink-0" /> No further
                      details
                    </p>
                  )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editing ? "Edit Contact" : "Add Contact"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-3">
            <div>
              <Label htmlFor="fullName">Full Name</Label>
              <Input
                id="fullName"
                {...register("fullName")}
                placeholder="e.g. Ahmad Zaki"
              />
              {errors.fullName && (
                <p className="text-xs text-destructive mt-1">
                  {errors.fullName.message}
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="position">Position/Title</Label>
              <Input
                id="position"
                {...register("position")}
                placeholder="e.g. Project Manager"
              />
            </div>
            <div>
              <Label htmlFor="phoneNumber">Phone Number</Label>
              <Input
                id="phoneNumber"
                {...register("phoneNumber")}
                placeholder="+60 12-345 6789"
              />
            </div>
            <div>
              <Label htmlFor="email">Email Address</Label>
              <Input
                id="email"
                type="email"
                {...register("email")}
                placeholder="name@example.com"
              />
              {errors.email && (
                <p className="text-xs text-destructive mt-1">
                  {errors.email.message}
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="department">Department</Label>
              <Input
                id="department"
                {...register("department")}
                placeholder="e.g. Operation"
              />
            </div>
            <div>
              <Label htmlFor="section">Section</Label>
              <Input
                id="section"
                {...register("section")}
                placeholder="e.g. Mechanical"
              />
            </div>
            <div>
              <Label htmlFor="claimResponsibility">Claim Responsibility</Label>
              <Input
                id="claimResponsibility"
                {...register("claimResponsibility")}
                placeholder="e.g. Invoice submission, PO follow-up"
              />
            </div>
            <DialogFooter>
              <Button
                type="submit"
                disabled={createMutation.isPending || updateMutation.isPending}
              >
                {editing ? "Save Changes" : "Add Contact"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
