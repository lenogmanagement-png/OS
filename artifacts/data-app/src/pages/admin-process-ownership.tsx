import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Network, UserPlus, X, BellRing, BellOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SearchableSelect } from "@/components/searchable-select";
import { SectionHeader, ReportCard } from "@/components/report-ui";
import { useToast } from "@/hooks/use-toast";
import {
  listProcessOwners,
  listOwnerCandidates,
  assignProcessOwner,
  removeProcessOwner,
  MODULE_KEYS,
  MODULE_LABELS,
  MODULES_WITH_ALERTS,
  type ModuleKey,
} from "@/lib/process-ownership-api";

/**
 * One module's owners. Assigning is additive — a module can be owned by
 * several people, because a real process usually is.
 */
function ModuleRow({
  moduleKey,
  owners,
  candidates,
  onAssign,
  onRemove,
  busy,
}: {
  moduleKey: ModuleKey;
  owners: { id: number; userId: number; firstName: string; lastName: string; position: string | null }[];
  candidates: { id: number; firstName: string; lastName: string; email: string; position: string | null }[];
  onAssign: (moduleKey: string, userId: number) => void;
  onRemove: (id: number) => void;
  busy: boolean;
}) {
  const [picked, setPicked] = useState("");
  const assignedIds = new Set(owners.map((o) => o.userId));
  const available = candidates.filter((c) => !assignedIds.has(c.id));
  const alerts = MODULES_WITH_ALERTS.includes(moduleKey);

  return (
    <div className="border rounded-lg p-3.5 bg-card space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="font-display text-[13px] font-bold uppercase tracking-[0.12em]">
          {MODULE_LABELS[moduleKey]}
        </span>
        <Badge variant="outline" className="text-[10px] gap-1">
          {alerts ? (
            <><BellRing className="w-3 h-3" /> Raises alerts</>
          ) : (
            <><BellOff className="w-3 h-3" /> No alerts yet</>
          )}
        </Badge>
        <span className="ml-auto text-[11px] text-muted-foreground">
          {owners.length === 0 ? "Unassigned" : `${owners.length} owner${owners.length === 1 ? "" : "s"}`}
        </span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {owners.length === 0 && (
          <span className="text-xs text-muted-foreground">
            Nobody is accountable for this module yet.
          </span>
        )}
        {owners.map((o) => (
          <span
            key={o.id}
            className="inline-flex items-center gap-1.5 rounded-full border bg-muted/40 pl-2.5 pr-1 py-1 text-xs"
          >
            <span className="font-medium">
              {o.firstName} {o.lastName}
            </span>
            {o.position && <span className="text-muted-foreground">· {o.position}</span>}
            <button
              type="button"
              onClick={() => onRemove(o.id)}
              disabled={busy}
              title="Remove owner"
              className="rounded-full p-0.5 hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <div className="w-full sm:w-80">
          <SearchableSelect
            value={picked}
            onChange={setPicked}
            options={available.map((c) => ({
              value: String(c.id),
              label: `${c.firstName} ${c.lastName}${c.position ? ` — ${c.position}` : ""}`,
            }))}
            placeholder="Assign a user…"
            searchPlaceholder="Search by name or position…"
            emptyText="No available user."
            disabled={busy || available.length === 0}
          />
        </div>
        <Button
          size="sm"
          className="h-8 gap-1.5"
          disabled={!picked || busy}
          onClick={() => {
            onAssign(moduleKey, Number(picked));
            setPicked("");
          }}
        >
          <UserPlus className="w-3.5 h-3.5" /> Assign
        </Button>
      </div>
    </div>
  );
}

export default function AdminProcessOwnership() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: owners, isLoading, error } = useQuery({
    queryKey: ["process-owners"],
    queryFn: listProcessOwners,
  });
  const { data: candidates } = useQuery({
    queryKey: ["process-owner-candidates"],
    queryFn: listOwnerCandidates,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["process-owners"] });
    // The bell reads whatever the signed-in user owns, so it has to re-read too.
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
  };

  const assignMutation = useMutation({
    mutationFn: ({ moduleKey, userId }: { moduleKey: string; userId: number }) =>
      assignProcessOwner(moduleKey, userId),
    onSuccess: () => { invalidate(); toast({ title: "Owner assigned" }); },
    onError: (err: unknown) =>
      toast({ title: "Failed to assign", description: String(err), variant: "destructive" }),
  });

  const removeMutation = useMutation({
    mutationFn: (id: number) => removeProcessOwner(id),
    onSuccess: () => { invalidate(); toast({ title: "Owner removed" }); },
    onError: (err: unknown) =>
      toast({ title: "Failed to remove", description: String(err), variant: "destructive" }),
  });

  const busy = assignMutation.isPending || removeMutation.isPending;
  const byModule = (key: string) => (owners ?? []).filter((o) => o.moduleKey === key);

  return (
    <div className="p-6 space-y-5 max-w-[1100px] mx-auto">
      <div className="flex items-center gap-2.5 flex-wrap">
        <Network className="w-5 h-5 text-primary" />
        <h1 className="font-display text-[22px] font-bold uppercase tracking-[0.16em] leading-none">
          Process Ownership
        </h1>
      </div>

      <p className="text-xs text-muted-foreground max-w-2xl">
        Who is accountable for each module. An owner sees that module's
        outstanding actions in the notification bell — the same items a super
        admin sees, scoped to what they own.
      </p>

      <SectionHeader>Modules</SectionHeader>

      {error && (
        <ReportCard title="Not available">
          <p className="text-xs text-destructive">{String(error)}</p>
        </ReportCard>
      )}

      {isLoading && <p className="text-xs text-muted-foreground">Loading…</p>}

      {!isLoading && !error && (
        <div className="space-y-3">
          {MODULE_KEYS.map((key) => (
            <ModuleRow
              key={key}
              moduleKey={key}
              owners={byModule(key)}
              candidates={candidates ?? []}
              onAssign={(moduleKey, userId) => assignMutation.mutate({ moduleKey, userId })}
              onRemove={(id) => removeMutation.mutate(id)}
              busy={busy}
            />
          ))}
        </div>
      )}
    </div>
  );
}
