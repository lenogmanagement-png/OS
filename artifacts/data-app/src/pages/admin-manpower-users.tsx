import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Trash2,
  KeyRound,
  Users,
  CalendarDays,
  Search,
  Link as LinkIcon,
  ArrowLeft,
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
import { ManpowerUserRecordsReview } from "@/components/manpower-user-records-review";
import {
  adminListManpowerUsers,
  adminCreateManpowerUser,
  adminResetManpowerUserPassword,
  adminDeleteManpowerUser,
  adminUpdateLeaveEntitlement,
  adminUpdateLinkedManpower,
  adminListActiveManpowerForContract,
  type ManpowerUserAdminView,
} from "@/lib/manpower-users-admin-api";

type ContractOption = {
  id: number;
  ctrNumber: string | null;
  description: string | null;
  contractStartDate: string | null;
  contractEndDate: string | null;
};

async function fetchJson(url: string) {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json();
}

// Whole months remaining until the contract's end date, today. Negative
// means it's already ended.
function monthsRemaining(endDate: string | null): number | null {
  if (!endDate) return null;
  const end = new Date(endDate + "T00:00:00");
  if (isNaN(end.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let months =
    (end.getFullYear() - today.getFullYear()) * 12 +
    (end.getMonth() - today.getMonth());
  if (end.getDate() < today.getDate()) months -= 1;
  return months;
}

// Red wins over orange since 1 month left is also within 2 months —
// the more urgent condition takes the row color.
function contractRowClass(monthsLeft: number | null): string {
  if (monthsLeft === null) return "";
  if (monthsLeft <= 1) return "bg-red-50 hover:bg-red-100/70";
  if (monthsLeft <= 2) return "bg-orange-50 hover:bg-orange-100/70";
  return "";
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

function EditLinkedManpowerDialog({
  account,
}: {
  account: ManpowerUserAdminView;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [linkedId, setLinkedId] = useState(
    account.linkedManpowerId ? String(account.linkedManpowerId) : "",
  );

  const { data: options } = useQuery({
    queryKey: [
      "admin-manpower-users-active-manpower",
      String(account.attachedContractId),
    ],
    queryFn: () =>
      adminListActiveManpowerForContract(account.attachedContractId),
    enabled: open,
  });

  const mutation = useMutation({
    mutationFn: () =>
      adminUpdateLinkedManpower(account.id, linkedId ? Number(linkedId) : null),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-manpower-users"] });
      setOpen(false);
      toast({ title: "Linked record updated" });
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
        if (next)
          setLinkedId(
            account.linkedManpowerId ? String(account.linkedManpowerId) : "",
          );
      }}
    >
      <DialogTrigger asChild>
        <button
          title="Link Active Manpower record"
          className="text-muted-foreground hover:text-foreground transition-colors"
        >
          <LinkIcon className="w-3.5 h-3.5" />
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>
            Link Active Manpower Record — {account.name}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <p className="text-xs text-muted-foreground">
            Only records on this account's attached contract are shown. This
            drives the salary, contract period, and rate columns in the table.
          </p>
          <SearchableSelect
            value={linkedId}
            onChange={setLinkedId}
            options={(options ?? []).map((m) => ({
              value: String(m.id),
              label: `${m.name || "(no name)"} — ${m.position}`,
            }))}
            placeholder="Select a record… (or leave blank to unlink)"
            searchPlaceholder="Search by name or position…"
            emptyText="No Active Manpower records on this contract."
          />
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

function ContractManpowerAccounts({
  contractId,
  contractLabel,
  onBack,
}: {
  contractId: number;
  contractLabel: string;
  onBack: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<{
    id: number;
    name: string;
    nric: string;
    position: string | null;
  } | null>(null);

  const [nric, setNric] = useState("");
  const [idName, setIdName] = useState("");
  const [password, setPassword] = useState("");
  const [linkedManpowerId, setLinkedManpowerId] = useState("");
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

  const { data: activeManpowerOptions } = useQuery({
    queryKey: ["admin-manpower-users-active-manpower", String(contractId)],
    queryFn: () => adminListActiveManpowerForContract(contractId),
  });

  const getContract = (id: number) => contracts?.find((c) => c.id === id);

  // Only Active Manpower records that don't already have an account —
  // this is what actually enforces "the manpower cannot be duplicated":
  // once a record has an account, it disappears from this list entirely,
  // there's no way to pick it again from here.
  const linkedIds = new Set(
    (manpowerUsers ?? [])
      .map((m) => m.linkedManpowerId)
      .filter((id): id is number => id != null),
  );
  const availableActiveManpower = (activeManpowerOptions ?? []).filter(
    (m) => !linkedIds.has(m.id),
  );
  const selectedRecord = availableActiveManpower.find(
    (m) => String(m.id) === linkedManpowerId,
  );

  const contractManpowerUsers = (manpowerUsers ?? []).filter(
    (m) => m.attachedContractId === contractId,
  );
  const filteredManpowerUsers = contractManpowerUsers.filter((m) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      m.name.toLowerCase().includes(q) ||
      m.idName.toLowerCase().includes(q) ||
      (m.position ?? "").toLowerCase().includes(q)
    );
  });

  function resetForm() {
    setNric("");
    setIdName("");
    setPassword("");
    setLinkedManpowerId("");
    setAnnualEntitlement("");
    setCompassionateEntitlement("");
    setMaternityEntitlement("");
  }

  const createMutation = useMutation({
    mutationFn: () =>
      adminCreateManpowerUser({
        name: selectedRecord?.name || "",
        nric,
        idName,
        password,
        position: selectedRecord?.position || null,
        attachedContractId: contractId,
        linkedManpowerId: linkedManpowerId ? Number(linkedManpowerId) : null,
        annualLeaveEntitlement: annualEntitlement || "0",
        compassionateLeaveEntitlement: compassionateEntitlement || "0",
        maternityPaternityLeaveEntitlement: maternityEntitlement || "0",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-manpower-users"] });
      queryClient.invalidateQueries({
        queryKey: ["admin-manpower-users-active-manpower", String(contractId)],
      });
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

  if (selectedUser) {
    return (
      <ManpowerUserRecordsReview
        userId={selectedUser.id}
        name={selectedUser.name}
        nric={selectedUser.nric}
        position={selectedUser.position}
        onBack={() => setSelectedUser(null)}
      />
    );
  }

  return (
    <div className="p-6 max-w-[1600px] mx-auto space-y-6">
      <button
        onClick={onBack}
        className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Back to contracts
      </button>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold flex items-center gap-2">
            <Users className="w-5 h-5 text-primary" />
            Manpower Accounts — {contractLabel}
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Accounts can only be created from an Active Manpower record already
            registered on this contract. Once a record has an account, it won't
            show up again as an option here.
          </p>
        </div>
        <Dialog
          open={dialogOpen}
          onOpenChange={(next) => {
            setDialogOpen(next);
            if (!next) resetForm();
          }}
        >
          <DialogTrigger asChild>
            <Button
              className="gap-1.5"
              disabled={availableActiveManpower.length === 0}
              title={
                availableActiveManpower.length === 0
                  ? "Every Active Manpower record on this contract already has an account"
                  : undefined
              }
            >
              <Plus className="w-3.5 h-3.5" /> New Account
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>New Manpower Account</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 py-2">
              <div className="space-y-1.5">
                <Label>Active Manpower Record</Label>
                <SearchableSelect
                  value={linkedManpowerId}
                  onChange={setLinkedManpowerId}
                  options={availableActiveManpower.map((m) => ({
                    value: String(m.id),
                    label: `${m.name || "(no name)"} — ${m.position}`,
                  }))}
                  placeholder="Select a person…"
                  searchPlaceholder="Search by name or position…"
                  emptyText="No available records — everyone already has an account."
                />
                <p className="text-[11px] text-muted-foreground">
                  Only people not yet linked to an account are listed. Name and
                  Position below are copied from this record, not typed.
                </p>
              </div>
              {selectedRecord && (
                <div className="grid grid-cols-2 gap-3 bg-muted/40 rounded-md p-2.5 text-xs">
                  <div>
                    <span className="text-muted-foreground">Name: </span>
                    {selectedRecord.name || "—"}
                  </div>
                  <div>
                    <span className="text-muted-foreground">Position: </span>
                    {selectedRecord.position}
                  </div>
                </div>
              )}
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
                  !linkedManpowerId ||
                  !nric ||
                  !idName ||
                  password.length < 6 ||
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
          placeholder="Search by name, ID name, or position…"
          className="pl-9"
        />
      </div>

      <div className="border rounded-lg overflow-x-auto">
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
        {filteredManpowerUsers.length > 0 && (
          <table className="w-full text-xs border-collapse">
            <thead className="bg-muted/50">
              <tr>
                <th className="px-3 py-2 text-left border-b border-border">
                  Name
                </th>
                <th className="px-3 py-2 text-left border-b border-border">
                  Contract Ends
                </th>
                <th className="px-3 py-2 text-left border-b border-border">
                  Contract Position
                </th>
                <th className="px-3 py-2 text-center border-b border-border">
                  Salary &amp; Total Cost
                </th>
                <th className="px-3 py-2 text-center border-b border-border">
                  Cost Mark Up
                </th>
                <th className="px-3 py-2 text-center border-b border-border">
                  Claim Rate &amp; Profit
                </th>
                <th className="px-3 py-2 text-center border-b border-border">
                  Status
                </th>
                <th className="px-3 py-2 text-center border-b border-border">
                  Annual
                  <br />
                  <span className="font-normal text-muted-foreground">
                    Used / Balance
                  </span>
                </th>
                <th className="px-3 py-2 text-center border-b border-border">
                  Compassionate
                  <br />
                  <span className="font-normal text-muted-foreground">
                    Used / Balance
                  </span>
                </th>
                <th className="px-3 py-2 text-center border-b border-border">
                  Mat./Pat.
                  <br />
                  <span className="font-normal text-muted-foreground">
                    Used / Balance
                  </span>
                </th>
                <th className="px-3 py-2 text-right border-b border-border">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredManpowerUsers.map((m) => {
                const contract = getContract(m.attachedContractId);
                const monthsLeft = monthsRemaining(
                  contract?.contractEndDate ?? null,
                );
                const used = m.leaveUsed ?? {
                  annual: 0,
                  compassionate: 0,
                  maternityPaternity: 0,
                };
                const annualBalance =
                  Number(m.annualLeaveEntitlement) - used.annual;
                const compassionateBalance =
                  Number(m.compassionateLeaveEntitlement) - used.compassionate;
                const maternityBalance =
                  Number(m.maternityPaternityLeaveEntitlement) -
                  used.maternityPaternity;
                return (
                  <tr
                    key={m.id}
                    className={`border-b border-border/60 ${contractRowClass(monthsLeft)}`}
                  >
                    <td className="px-3 py-2">
                      <button
                        onClick={() =>
                          setSelectedUser({
                            id: m.id,
                            name: m.name,
                            nric: m.nric,
                            position: m.position,
                          })
                        }
                        className="text-left hover:underline"
                        title="View this account's timesheet, leave, and OT records"
                      >
                        <p className="font-medium">
                          {m.name}{" "}
                          <span className="text-muted-foreground font-normal">
                            ({m.idName})
                          </span>
                        </p>
                        <p className="text-muted-foreground">
                          {m.position || "No position set"}
                        </p>
                      </button>
                    </td>
                    <td className="px-3 py-2">
                      {contract?.contractEndDate ? (
                        <>
                          {new Date(
                            contract.contractEndDate + "T00:00:00",
                          ).toLocaleDateString("en-MY", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                          {monthsLeft !== null && (
                            <span
                              className={
                                monthsLeft <= 1
                                  ? "block text-red-700 font-semibold"
                                  : monthsLeft <= 2
                                    ? "block text-orange-700 font-semibold"
                                    : "block text-muted-foreground"
                              }
                            >
                              {monthsLeft < 0
                                ? "Ended"
                                : `${monthsLeft} month${monthsLeft === 1 ? "" : "s"} left`}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {m.activeManpower?.contractItem || (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center tabular-nums">
                      {m.activeManpower?.salary != null ? (
                        <>
                          {m.activeManpower.salary.toFixed(2)}
                          <span className="block text-muted-foreground">
                            {m.activeManpower.totalCost != null
                              ? m.activeManpower.totalCost.toFixed(2)
                              : "—"}
                          </span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center tabular-nums">
                      {m.activeManpower?.basicCosting != null
                        ? `${(m.activeManpower.basicCosting * 100).toFixed(0)}%`
                        : "—"}
                    </td>
                    <td className="px-3 py-2 text-center tabular-nums">
                      {m.activeManpower?.claimRate != null ? (
                        <>
                          {m.activeManpower.claimRate.toFixed(2)}
                          <span
                            className={`block ${(m.activeManpower.profit ?? 0) >= 0 ? "text-emerald-700" : "text-red-700"}`}
                          >
                            {m.activeManpower.profit != null
                              ? m.activeManpower.profit.toFixed(2)
                              : "—"}
                          </span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center">
                      {m.activeManpower ? (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            m.activeManpower.status === "Active"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {m.activeManpower.status.toUpperCase()}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center tabular-nums">
                      {used.annual} / {annualBalance}
                    </td>
                    <td className="px-3 py-2 text-center tabular-nums">
                      {used.compassionate} / {compassionateBalance}
                    </td>
                    <td className="px-3 py-2 text-center tabular-nums">
                      {used.maternityPaternity} / {maternityBalance}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center justify-end gap-2">
                        <EditLinkedManpowerDialog account={m} />
                        <EditLeaveEntitlementDialog account={m} />
                        <button
                          title="Reset password"
                          onClick={() => {
                            const next = prompt(
                              `New password for ${m.name} (min 6 characters):`,
                            );
                            if (next && next.length >= 6) {
                              resetPasswordMutation.mutate({
                                id: m.id,
                                password: next,
                              });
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
                              confirm(
                                `Remove ${m.name}'s account? This can't be undone.`,
                              )
                            ) {
                              deleteMutation.mutate(m.id);
                            }
                          }}
                          className="text-muted-foreground hover:text-destructive transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function ContractRecordList({
  onSelect,
}: {
  onSelect: (contractId: number, label: string) => void;
}) {
  const [search, setSearch] = useState("");

  const { data: contracts, isLoading: contractsLoading } = useQuery({
    queryKey: ["admin-manpower-users-contracts"],
    queryFn: () => fetchJson("/api/contracts") as Promise<ContractOption[]>,
  });

  const { data: manpowerUsers } = useQuery({
    queryKey: ["admin-manpower-users"],
    queryFn: adminListManpowerUsers,
  });

  const countByContract = new Map<number, number>();
  for (const m of manpowerUsers ?? []) {
    countByContract.set(
      m.attachedContractId,
      (countByContract.get(m.attachedContractId) ?? 0) + 1,
    );
  }

  const filteredContracts = (contracts ?? []).filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      (c.ctrNumber ?? "").toLowerCase().includes(q) ||
      (c.description ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="p-6 max-w-[1600px] mx-auto space-y-6">
      <div>
        <h1 className="text-lg font-bold flex items-center gap-2">
          <Users className="w-5 h-5 text-primary" />
          Manpower Accounts
        </h1>
        <p className="text-xs text-muted-foreground mt-1">
          Pick a contract to see or create the login accounts for people
          registered as Active Manpower on it.
        </p>
      </div>

      <div className="relative">
        <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by CTR number or description…"
          className="pl-9"
        />
      </div>

      <div className="border rounded-lg divide-y divide-border">
        {contractsLoading && (
          <div className="p-8 text-center text-sm text-muted-foreground">
            Loading…
          </div>
        )}
        {!contractsLoading && filteredContracts.length === 0 && (
          <div className="p-8 text-center text-sm text-muted-foreground">
            No contracts match.
          </div>
        )}
        {filteredContracts.map((c) => {
          const label = c.ctrNumber || `#${c.id}`;
          const count = countByContract.get(c.id) ?? 0;
          return (
            <button
              key={c.id}
              onClick={() => onSelect(c.id, label)}
              className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-muted/40 transition-colors"
            >
              <div>
                <p className="text-sm font-medium">{label}</p>
                {c.description && (
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {c.description}
                  </p>
                )}
              </div>
              <span className="text-xs text-muted-foreground shrink-0">
                {count} account{count === 1 ? "" : "s"}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function AdminManpowerUsers() {
  const [selected, setSelected] = useState<{
    id: number;
    label: string;
  } | null>(null);

  if (!selected) {
    return (
      <ContractRecordList
        onSelect={(id, label) => setSelected({ id, label })}
      />
    );
  }

  return (
    <ContractManpowerAccounts
      contractId={selected.id}
      contractLabel={selected.label}
      onBack={() => setSelected(null)}
    />
  );
}
