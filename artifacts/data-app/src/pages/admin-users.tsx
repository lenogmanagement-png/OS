import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, Check, X, Mail, Phone, Building2, KeyRound } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  adminListUsers,
  adminApproveUser,
  adminRejectUser,
  adminResetPassword,
  type PublicUser,
  type UserStatus,
} from "@/lib/auth-api";

const STATUS_TABS: { value: UserStatus | "all"; label: string }[] = [
  { value: "pending", label: "Pending" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "all", label: "All" },
];

function statusBadgeVariant(status: UserStatus): "default" | "secondary" | "destructive" {
  if (status === "approved") return "default";
  if (status === "rejected") return "destructive";
  return "secondary";
}

function UserCard({ user }: { user: PublicUser }) {
  const [expanded, setExpanded] = useState(false);
  const [showResetDialog, setShowResetDialog] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const approve = useMutation({
    mutationFn: () => adminApproveUser(user.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      toast({ title: `${user.firstName} ${user.lastName} approved` });
    },
    onError: (err: unknown) => {
      toast({ title: "Failed to approve", description: String(err), variant: "destructive" });
    },
  });

  const reject = useMutation({
    mutationFn: () => adminRejectUser(user.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      toast({ title: `${user.firstName} ${user.lastName} rejected` });
    },
    onError: (err: unknown) => {
      toast({ title: "Failed to reject", description: String(err), variant: "destructive" });
    },
  });

  const resetPassword = useMutation({
    mutationFn: () => adminResetPassword(user.id, newPassword),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      toast({ title: `${user.firstName} ${user.lastName}'s password has been reset` });
      setShowResetDialog(false);
      setNewPassword("");
      setConfirmPassword("");
    },
    onError: (err: unknown) => {
      toast({ title: "Failed to reset password", description: String(err), variant: "destructive" });
    },
  });

  const affiliation = user.companyType === "lenog" ? `Lenog Sdn Bhd — ${user.department}` : user.companyName;

  const canReset = newPassword.length >= 8 && newPassword === confirmPassword;

  return (
    <>
      <Card>
        <CardHeader
          className="cursor-pointer flex-row items-center justify-between gap-4 py-4"
          onClick={() => setExpanded((v) => !v)}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="min-w-0">
              <p className="font-medium truncate">{user.firstName} {user.lastName}</p>
              <p className="text-sm text-muted-foreground truncate">{affiliation}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Badge variant={statusBadgeVariant(user.status)} className="capitalize">{user.status}</Badge>
            {user.role === "super_admin" && <Badge variant="outline">Super Admin</Badge>}
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </div>
        </CardHeader>

        {expanded && (
          <CardContent className="pt-0 space-y-3 border-t">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm pt-4">
              <div className="flex items-center gap-2 text-muted-foreground">
                <Mail className="h-4 w-4" /> {user.email}
              </div>
              <div className="flex items-center gap-2 text-muted-foreground">
                <Phone className="h-4 w-4" /> {user.phone}
              </div>
              <div className="flex items-center gap-2 text-muted-foreground">
                <Building2 className="h-4 w-4" /> {affiliation}
              </div>
              <div className="text-muted-foreground">
                Requested {new Date(user.createdAt).toLocaleDateString()}
              </div>
              {user.approvedAt && (
                <div className="text-muted-foreground sm:col-span-2">
                  {user.status === "approved" ? "Approved" : "Rejected"} on{" "}
                  {new Date(user.approvedAt).toLocaleDateString()}
                </div>
              )}
            </div>

            <div className="flex gap-2 pt-2 flex-wrap">
              {user.status === "pending" && (
                <>
                  <Button size="sm" onClick={() => approve.mutate()} disabled={approve.isPending}>
                    <Check className="h-4 w-4 mr-1" /> Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => reject.mutate()}
                    disabled={reject.isPending}
                  >
                    <X className="h-4 w-4 mr-1" /> Reject
                  </Button>
                </>
              )}
              <Button size="sm" variant="outline" onClick={() => setShowResetDialog(true)}>
                <KeyRound className="h-4 w-4 mr-1" /> Reset Password
              </Button>
            </div>
          </CardContent>
        )}
      </Card>

      <Dialog open={showResetDialog} onOpenChange={setShowResetDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset Password</DialogTitle>
            <DialogDescription>
              Set a new password for {user.firstName} {user.lastName}.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor={`pwd-${user.id}`}>New Password</Label>
              <Input
                id={`pwd-${user.id}`}
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min 8 characters"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`confirm-${user.id}`}>Confirm Password</Label>
              <Input
                id={`confirm-${user.id}`}
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat password"
              />
              {confirmPassword && newPassword !== confirmPassword && (
                <p className="text-sm text-destructive">Passwords do not match</p>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowResetDialog(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => resetPassword.mutate()}
              disabled={!canReset || resetPassword.isPending}
            >
              {resetPassword.isPending ? "Saving..." : "Reset Password"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default function AdminUsers() {
  const [tab, setTab] = useState<UserStatus | "all">("pending");

  const { data: users, isLoading } = useQuery({
    queryKey: ["admin-users", tab],
    queryFn: () => adminListUsers(tab),
  });

  return (
    <div className="p-6 space-y-6 max-w-3xl mx-auto">
      <div>
        <h1 className="text-2xl font-semibold">Users</h1>
        <p className="text-muted-foreground">Review registration requests and manage existing users.</p>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as UserStatus | "all")}>
        <TabsList>
          {STATUS_TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>{t.label}</TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="space-y-3">
        {isLoading && <p className="text-muted-foreground">Loading...</p>}
        {!isLoading && users?.length === 0 && (
          <p className="text-muted-foreground">No {tab === "all" ? "" : tab} users.</p>
        )}
        {users?.map((u) => <UserCard key={u.id} user={u} />)}
      </div>
    </div>
  );
}
