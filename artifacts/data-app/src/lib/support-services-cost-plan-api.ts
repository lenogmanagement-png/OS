import type {
  SupportServicesCostPlan,
  SupportServicesProfitability,
  SupportCostPlanInput,
} from "@workspace/db/support-services-cost-plans";

export class CostPlanError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
async function request(
  contractId: number,
  body?: SupportCostPlanInput,
): Promise<SupportServicesCostPlan> {
  const response = await fetch(
    `/api/contracts/${contractId}/support-services-cost-plan`,
    {
      credentials: "include",
      ...(body
        ? {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : {}),
    },
  );
  const value = await response.json().catch(() => null);
  if (!response.ok)
    throw new CostPlanError(
      value?.error || "Could not load or save the cost plan.",
      response.status,
    );
  return value;
}
export const getSupportCostPlan = (contractId: number) => request(contractId);
export const saveSupportCostPlan = (
  contractId: number,
  input: SupportCostPlanInput,
) => request(contractId, input);
export const supportCostPlanKey = (contractId: number) =>
  ["support-services-cost-plan", contractId] as const;

export const supportProfitabilityKey = (srfId: number) =>
  ["contract-support-profitability", srfId] as const;
export async function getSupportProfitability(
  srfId: number,
): Promise<SupportServicesProfitability> {
  const response = await fetch(
    `/api/contracts/${srfId}/support-services-profitability`,
    { credentials: "include" },
  );
  const value = await response.json().catch(() => null);
  if (!response.ok)
    throw new CostPlanError(
      value?.error || "Could not load assigned manpower costs.",
      response.status,
    );
  return value;
}
