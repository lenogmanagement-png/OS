import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Save, Trash2 } from "lucide-react";
import {
  SUPPORT_COST_CATEGORIES,
  supportCostPlanInputSchema,
  type SupportCostCategory,
  type SupportCostCategoryPlan,
  type SupportCostPlanInput,
  type SupportServicesCostPlan,
} from "@workspace/db/support-services-cost-plans";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useModulePermission } from "@/components/module-scope";
import { useToast } from "@/hooks/use-toast";
import {
  CostPlanError,
  getSupportCostPlan,
  saveSupportCostPlan,
  supportCostPlanKey,
} from "@/lib/support-services-cost-plan-api";

type RosterPerson = {
  id: number;
  name?: string | null;
  position: string;
  status?: string | null;
};

export function SupportServicesCostPlanTab({
  contractId,
  manpower,
  manpowerLoading,
  presenting = false,
}: {
  contractId: number;
  manpower: RosterPerson[];
  manpowerLoading: boolean;
  presenting?: boolean;
}) {
  const { canWrite } = useModulePermission();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: supportCostPlanKey(contractId),
    queryFn: () => getSupportCostPlan(contractId),
    enabled: !presenting,
  });
  const [draft, setDraft] = useState<SupportServicesCostPlan | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  useEffect(() => {
    if (query.data && !dirty) setDraft(query.data);
  }, [query.data, dirty]);

  const update = (
    key: SupportCostCategory,
    patch: Partial<SupportCostCategoryPlan>,
  ) => {
    if (!canWrite || saving) return;
    setDraft((current) =>
      current
        ? {
            ...current,
            categories: {
              ...current.categories,
              [key]: { ...current.categories[key], ...patch },
            },
          }
        : current,
    );
    setDirty(true);
  };
  const save = async () => {
    if (!draft || !canWrite || saving) return;
    const parsed = supportCostPlanInputSchema.safeParse({
      revision: draft.revision,
      categories: Object.fromEntries(
        SUPPORT_COST_CATEGORIES.map(({ key }) => [
          key,
          {
            checked: draft.categories[key].checked,
            price: draft.categories[key].price,
            manpowerIds: draft.categories[key].manpower.map(
              (person) => person.manpowerId,
            ),
          },
        ]),
      ) as SupportCostPlanInput["categories"],
    });
    if (!parsed.success) {
      toast({
        title: "Check the cost plan",
        description: parsed.error.issues[0]?.message,
        variant: "destructive",
      });
      return;
    }
    setSaving(true);
    try {
      const saved = await saveSupportCostPlan(contractId, parsed.data);
      queryClient.setQueryData(supportCostPlanKey(contractId), saved);
      void queryClient.invalidateQueries({
        predicate: (query) => {
          const key = query.queryKey[0];
          return (
            typeof key === "string" &&
            (key.includes("contract") || key === "srfs")
          );
        },
      });
      setDraft(saved);
      setDirty(false);
      setConflict(false);
      toast({ title: "Cost plan saved" });
    } catch (error) {
      setConflict(error instanceof CostPlanError && error.status === 409);
      toast({
        title: "Couldn't save the cost plan",
        description:
          error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  // Keep the draft mounted while presenting without putting costs in the DOM.
  if (presenting) return null;

  if (!draft && query.isError)
    return (
      <div className="rounded-lg border bg-card p-6 space-y-3">
        <p className="text-sm text-destructive">{query.error.message}</p>
        <Button variant="outline" onClick={() => query.refetch()}>
          Try again
        </Button>
      </div>
    );
  if (!draft)
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading cost plan…
      </div>
    );

  return (
    <div className="space-y-4" data-support-cost-plan>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
        <div>
          <h2 className="font-semibold">Cost Planning</h2>
          <p className="text-sm text-muted-foreground">
            Select cost categories, enter a price per person and assign contract
            manpower. Checked costs contribute to total cost and margin on each SRF
            covering those people.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {dirty && (
            <span className="text-xs text-amber-700 dark:text-amber-400">
              Unsaved changes
            </span>
          )}
          {canWrite && (
            <Button
              onClick={save}
              disabled={saving || !dirty || conflict}
              className="gap-1.5"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Save Cost Plan
            </Button>
          )}
        </div>
      </div>
      {conflict && (
        <div
          role="alert"
          className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-4 text-sm space-y-2"
        >
          <p>
            This plan changed in another session. Your edits are kept here.
            Reloading replaces them with the latest saved plan.
          </p>
          <Button
            variant="outline"
            onClick={async () => {
              const result = await query.refetch();
              if (result.data && !result.error) {
                setDraft(result.data);
                setDirty(false);
                setConflict(false);
              }
            }}
          >
            Reload latest plan
          </Button>
        </div>
      )}
      {!manpowerLoading &&
        !manpower.some((person) => person.status !== "Inactive") && (
          <p className="text-sm text-muted-foreground">
            Register manpower in Active Manpower to assign them to these costs.
          </p>
        )}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {SUPPORT_COST_CATEGORIES.map(({ key, label }) => {
          const category = draft.categories[key];
          const disabled = !canWrite || saving;
          const options = manpower.filter(
            (person) =>
              person.status !== "Inactive" &&
              !category.manpower.some(
                (assigned) => assigned.manpowerId === person.id,
              ),
          );
          return (
            <section
              key={key}
              className="rounded-lg border bg-card overflow-hidden"
              aria-label={label}
            >
              <div className="flex items-center justify-between gap-3 border-b bg-muted/20 p-4">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id={`cost-${key}`}
                    checked={category.checked}
                    disabled={disabled}
                    onCheckedChange={(value) =>
                      update(key, { checked: value === true })
                    }
                  />
                  <Label htmlFor={`cost-${key}`} className="font-semibold">
                    {label}
                  </Label>
                </div>
                <div className="w-36">
                  <Label className="text-xs" htmlFor={`cost-price-${key}`}>
                    Price per manpower (RM)
                  </Label>
                  <Input
                    id={`cost-price-${key}`}
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={category.price ?? ""}
                    disabled={disabled || !category.checked}
                    onChange={(event) =>
                      update(key, { price: event.target.value || null })
                    }
                    className="mt-1 text-right tabular-nums"
                  />
                </div>
              </div>
              <div className="p-4 space-y-3">
                <Select
                  value=""
                  disabled={
                    disabled ||
                    !category.checked ||
                    manpowerLoading ||
                    options.length === 0
                  }
                  onValueChange={(value) => {
                    const person = options.find(
                      (person) => person.id === Number(value),
                    );
                    if (person)
                      update(key, {
                        manpower: [
                          ...category.manpower,
                          {
                            manpowerId: person.id,
                            name: person.name?.trim() || person.position,
                            position: person.position,
                          },
                        ],
                      });
                  }}
                >
                  <SelectTrigger aria-label={`Add manpower to ${label}`}>
                    <SelectValue
                      placeholder={
                        manpowerLoading ? "Loading manpower…" : "Add manpower…"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((person) => (
                      <SelectItem key={person.id} value={String(person.id)}>
                        {person.name || "Unnamed manpower"} — {person.position}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <div className="overflow-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-xs text-muted-foreground">
                        <th className="py-2 text-left font-medium">Manpower</th>
                        <th className="py-2 text-left font-medium">Position</th>
                        {canWrite && (
                          <th className="w-10">
                            <span className="sr-only">Remove</span>
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {category.manpower.length === 0 ? (
                        <tr>
                          <td
                            colSpan={canWrite ? 3 : 2}
                            className="py-5 text-center text-xs text-muted-foreground"
                          >
                            No manpower assigned.
                          </td>
                        </tr>
                      ) : (
                        category.manpower.map((person) => (
                          <tr
                            key={person.manpowerId}
                            className="border-b last:border-0"
                          >
                            <td className="py-2 pr-2">{person.name}</td>
                            <td className="py-2 pr-2 text-muted-foreground">
                              {person.position}
                            </td>
                            {canWrite && (
                              <td className="py-2 text-right">
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7"
                                  disabled={disabled || !category.checked}
                                  aria-label={`Remove ${person.name} from ${label}`}
                                  onClick={() =>
                                    update(key, {
                                      manpower: category.manpower.filter(
                                        (assigned) =>
                                          assigned.manpowerId !==
                                          person.manpowerId,
                                      ),
                                    })
                                  }
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </td>
                            )}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
