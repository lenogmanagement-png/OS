import { z } from "zod/v4";

export const SUPPORT_COST_CATEGORIES = [
  { key: "operation", label: "Operation Cost" },
  { key: "ppe", label: "PPE Cost" },
  { key: "plantEntry", label: "Plant Entry Cost" },
  { key: "male", label: "Male Cost" },
  { key: "female", label: "Female Cost" },
  { key: "miscellaneous", label: "Miscellaneous Cost" },
] as const;
export const supportCostCategoryKeys = [
  "operation",
  "ppe",
  "plantEntry",
  "male",
  "female",
  "miscellaneous",
] as const;
export type SupportCostCategory = (typeof supportCostCategoryKeys)[number];
export type SupportCostManpower = {
  manpowerId: number;
  name: string;
  position: string;
};
export type SupportCostCategoryPlan = {
  checked: boolean;
  price: string | null;
  manpower: SupportCostManpower[];
};
export type SupportCostCategories = Record<
  SupportCostCategory,
  SupportCostCategoryPlan
>;
export type SupportServicesCostPlan = {
  contractId: number;
  revision: number;
  categories: SupportCostCategories;
};

export function emptySupportCostCategories(): SupportCostCategories {
  const category = (): SupportCostCategoryPlan => ({
    checked: false,
    price: null,
    manpower: [],
  });
  return {
    operation: category(),
    ppe: category(),
    plantEntry: category(),
    male: category(),
    female: category(),
    miscellaneous: category(),
  };
}

const categoryInput = z
  .object({
    checked: z.boolean(),
    price: z
      .string()
      .regex(
        /^\d{1,12}(?:\.\d{1,2})?$/,
        "Enter a non-negative price with up to two decimal places.",
      )
      .nullable(),
    manpowerIds: z
      .array(z.number().int().positive())
      .max(1000)
      .refine(
        (ids) => new Set(ids).size === ids.length,
        "Manpower can only be added once to each cost.",
      ),
  })
  .strict();
export const supportCostPlanInputSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    categories: z.record(z.enum(supportCostCategoryKeys), categoryInput),
  })
  .strict();
export type SupportCostPlanInput = z.infer<typeof supportCostPlanInputSchema>;

export type SupportServicesProfitability = {
  /** Saved invoice amounts only; absent until invoice lines exist. */
  invoiceBreakdown?: { overtimeAndTraining: number; basicSalary: number; managementFee: number } | null;
  managementFee: number;
  assignedCost: number;
  basicSalary: number;
  statutoryContribution: number;
  overtimeCost: number;
  totalCost: number;
  profit: number;
  margin: number | null;
  feeSource: "invoice" | "claim" | "quotation";
};

/** Category prices are charged once per assigned person included in this SRF. */
export function supportServicesProfitability(
  categories: SupportCostCategories | undefined,
  manpowerIds: readonly number[],
  managementFee: number,
  feeSource: SupportServicesProfitability["feeSource"],
  labour: {
    basicSalary: number;
    statutoryContribution: number;
    overtimeCost: number;
  } = {
    basicSalary: 0,
    statutoryContribution: 0,
    overtimeCost: 0,
  },
): SupportServicesProfitability {
  const selected = new Set(manpowerIds);
  let costCents = 0;
  for (const { key } of SUPPORT_COST_CATEGORIES) {
    const category = categories?.[key];
    if (!category?.checked) continue;
    const price = Number(category.price ?? 0);
    if (!Number.isFinite(price) || price < 0) continue;
    const assigned = new Set(
      category.manpower.map((person) => person.manpowerId),
    );
    for (const id of assigned)
      if (selected.has(id)) costCents += Math.round(price * 100);
  }
  const fee = Number.isFinite(managementFee)
    ? Math.round(managementFee * 100) / 100
    : 0;
  const assignedCost = costCents / 100;
  const money = (value: number) =>
    Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
  const basicSalary = money(labour.basicSalary);
  const statutoryContribution = money(labour.statutoryContribution);
  const overtimeCost = money(labour.overtimeCost);
  const totalCost = money(
    basicSalary + statutoryContribution + overtimeCost + assignedCost,
  );
  // (Total Cost + Management Fee) − Total Cost equals the management fee.
  const profit = fee;
  const revenue = money(totalCost + profit);
  return {
    managementFee: fee,
    assignedCost,
    basicSalary,
    statutoryContribution,
    overtimeCost,
    totalCost,
    profit,
    margin: revenue > 0 ? Number((profit / revenue).toFixed(6)) : null,
    feeSource,
  };
}
