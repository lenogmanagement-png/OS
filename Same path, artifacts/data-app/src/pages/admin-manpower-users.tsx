import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Trash2,
  KeyRound,
  Users,
  CalendarDays,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/searchable-select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  adminListManpowerUsers,
  adminCreateManpowerUser,
  adminResetManpowerUserPassword,
  adminDeleteManpowerUser,
  adminUpdateLeaveEntitlement,
  type ManpowerUserAdminView,
} from "@/lib/manpower-users-admin-api";

type ContractOption = {
  id: number;
  ctrNumber: string | null;
  description: string | null;
};

async function fetchJson(url: string) {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json();
}

function EditLeaveEntitlementDialog({
  account,
}: {
  account: ManpowerUserAdminView;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [annual, setAnnual] = useState(account.annualLeaveEntitlement);
  const [compassionate, setCompassionate] = useState(
    account.compassionateLeaveEntitlement,
  );
  const [maternity, setMaternity] = useState(
    account.maternityPaternityLeaveEntitlement,
  );

  const mutation = useMutation({
    mutationFn: () =>
      adminUpdateLeaveEntitlement(account.id, {
        annualLeaveEntitlement: annual,
        compassionateLeaveEntitlement: compassionate,
        maternityPaternityLeaveEntitlement: maternity,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-manpower-users"] });
      setOpen(false);
      toast({ title: "Leave balance updated" });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to update",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          // Reset to the account's current stored values each time the
          // dialog opens, in case another edit happened since last time.
          setAnnual(account.annualLeaveEntitlement);
          setCompassionate(account.compassionateLeaveEntitlement);
          setMaternity(account.maternityPaternityLeaveEntitlement);
        }
      }}
    >
      <DialogTrigger asChild>
        <button
          title="Edit leave balance"
          className="text-muted-foreground hover:text-foreground transition-colors"
        >
          <CalendarDays className="w-3.5 h-3.5" />
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Edit Leave Balance — {account.name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <p className="text-xs text-muted-foreground">
            This sets the total entitlement — remaining balance is entitlement
            minus whatever leave they've already applied for. Changing this
            doesn't touch their existing applications.
          </p>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <Label className="text-[11px]">Annual</Label>
              <Input
                type="number"
                step="0.5"
                value={annual}
                onChange={(e) => setAnnual(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px]">Compassionate</Label>
              <Input
                type="number"
                step="0.5"
                value={compassionate}
                onChange={(e) => setCompassionate(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px]">Mat./Pat.</Label>
              <Input
                type="number"
                step="0.5"
                value={maternity}
                onChange={(e) => setMaternity(e.target.value)}
              />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button
            disabled={mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function AdminManpowerUsers() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);

  const [name, setName] = useState("");
  const [nric, setNric] = useState("");
  const [idName, setIdName] = useState("");
  const [password, setPassword] = useState("");
  const [position, setPosition] = useState("");
  const [contractId, setContractId] = useState("");
  const [annualEntitlement, setAnnualEntitlement] = useState("");
  const [compassionateEntitlement, setCompassionateEntitlement] = useState("");
  const [maternityEntitlement, setMaternityEntitlement] = useState("");
  const [search, setSearch] = useState("");

  const { data: manpowerUsers, isLoading } = useQuery({
    queryKey: ["admin-manpower-users"],
    queryFn: adminListManpowerUsers,
  });

  const { data: contracts } = useQuery({
    queryKey: ["admin-manpower-users-contracts"],
    queryFn: () => fetchJson("/api/contracts") as Promise<ContractOption[]>,
  });

  const contractLabel = (id: number) => {
    const c = contracts?.find((c) => c.id === id);
    return c ? c.ctrNumber || `#${c.id}` : `#${id}`;
  };

  const filteredManpowerUsers = (manpowerUsers ?? []).filter((m) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      m.name.toLowerCase().includes(q) ||
      m.idName.toLowerCase().includes(q) ||
      (m.position ?? "").toLowerCase().includes(q) ||
      contractLabel(m.attachedContractId).toLowerCase().includes(q)
    );
  });

  function resetForm() {
    setName("");
    setNric("");
    setIdName("");
    setPassword("");
    setPosition("");
    setContractId("");
    setAnnualEntitlement("");
    setCompassionateEntitlement("");
    setMaternityEntitlement("");
  }

  const createMutation = useMutation({
    mutationFn: () =>
      adminCreateManpowerUser({
        name,
        nric,
        idName,
        password,
        position: position || null,
        attachedContractId: Number(contractId),
        annualLeaveEntitlement: annualEntitlement || "0",
        compassionateLeaveEntitlement: compassionateEntitlement || "0",
        maternityPaternityLeaveEntitlement: maternityEntitlement || "0",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-manpower-users"] });
      setDialogOpen(false);
      resetForm();
      toast({ title: "Manpower account created" });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to create account",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: adminDeleteManpowerUser,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-manpower-users"] });
      toast({ title: "Account removed" });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to remove",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  const resetPasswordMutation = useMutation({
    mutationFn: ({ id, password }: { id: number; password: string }) =>
      adminResetManpowerUserPassword(id, password),
    onSuccess: () => toast({ title: "Password reset" }),
    onError: (err: unknown) =>
      toast({
        title: "Failed to reset password",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold flex items-center gap-2">
            <Users className="w-5 h-5 text-primary" />
            Manpower Accounts
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Login accounts for the timesheet system — created here only, no
            self-registration. Logs in with ID Name, not email.
          </p>
        </div>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button className="gap-1.5">
              <Plus className="w-3.5 h-3.5" /> New Account
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>New Manpower Account</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 py-2">
              <div className="space-y-1.5">
                <Label>Name</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>NRIC</Label>
                <Input value={nric} onChange={(e) => setNric(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>ID Name (login)</Label>
                <Input
                  value={idName}
                  onChange={(e) => setIdName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Password</Label>
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Position</Label>
                <Input
                  value={position}
                  onChange={(e) => setPosition(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Attached Contract</Label>
                <SearchableSelect
                  value={contractId}
                  onChange={setContractId}
                  options={(contracts ?? []).map((c) => ({
                    value: String(c.id),
                    label: `${c.ctrNumber || `#${c.id}`}${c.description ? ` — ${c.description}` : ""}`,
                  }))}
                  placeholder="Select a contract…"
                  searchPlaceholder="Search by CTR number or description…"
                  emptyText="No matching contract."
                />
              </div>
              <div className="space-y-1.5 border-t pt-3">
                <Label className="text-xs text-muted-foreground">
                  Leave Entitlement (days per year)
                </Label>
                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[11px]">Annual</Label>
                    <Input
                      type="number"
                      step="0.5"
                      value={annualEntitlement}
                      onChange={(e) => setAnnualEntitlement(e.target.value)}
                      placeholder="0"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px]">Compassionate</Label>
                    <Input
                      type="number"
                      step="0.5"
                      value={compassionateEntitlement}
                      onChange={(e) =>
                        setCompassionateEntitlement(e.target.value)
                      }
                      placeholder="0"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px]">Mat./Pat.</Label>
                    <Input
                      type="number"
                      step="0.5"
                      value={maternityEntitlement}
                      onChange={(e) => setMaternityEntitlement(e.target.value)}
                      placeholder="0"
                    />
                  </div>
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button
                disabled={
                  !name ||
                  !nric ||
                  !idName ||
                  password.length < 6 ||
                  !contractId ||
                  createMutation.isPending
                }
                onClick={() => createMutation.mutate()}
              >
                Create Account
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="relative">
        <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name, ID name, position, or contract…"
          className="pl-9"
        />
      </div>

      <div className="border rounded-lg divide-y divide-border">
        {isLoading && (
          <div className="p-8 text-center text-sm text-muted-foreground">
            Loading…
          </div>
        )}
        {!isLoading && (manpowerUsers?.length ?? 0) === 0 && (
          <div className="p-8 text-center text-sm text-muted-foreground">
            No Manpower accounts yet.
          </div>
        )}
        {!isLoading &&
          (manpowerUsers?.length ?? 0) > 0 &&
          filteredManpowerUsers.length === 0 && (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No accounts match "{search}".
            </div>
          )}
        {filteredManpowerUsers.map((m) => (
          <div
            key={m.id}
            className="flex items-center justify-between px-4 py-3"
          >
            <div>
              <p className="text-sm font-medium">
                {m.name}{" "}
                <span className="text-muted-foreground font-normal">
                  ({m.idName})
                </span>
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {m.position || "No position set"} ·{" "}
                {contractLabel(m.attachedContractId)}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Leave entitlement: Annual {m.annualLeaveEntitlement} ·
                Compassionate {m.compassionateLeaveEntitlement} · Mat./Pat.{" "}
                {m.maternityPaternityLeaveEntitlement}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <EditLeaveEntitlementDialog account={m} />
              <button
                title="Reset password"
                onClick={() => {
                  const next = prompt(
                    `New password for ${m.name} (min 6 characters):`,
                  );
                  if (next && next.length >= 6) {
                    resetPasswordMutation.mutate({ id: m.id, password: next });
                  } else if (next) {
                    toast({
                      title: "Password too short",
                      description: "Must be at least 6 characters.",
                      variant: "destructive",
                    });
                  }
                }}
                className="text-muted-foreground hover:text-foreground transition-colors"
              >
                <KeyRound className="w-3.5 h-3.5" />
              </button>
              <button
                title="Remove account"
                onClick={() => {
                  if (
                    confirm(`Remove ${m.name}'s account? This can't be undone.`)
                  ) {
                    deleteMutation.mutate(m.id);
                  }
                }}
                className="text-muted-foreground hover:text-destructive transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
