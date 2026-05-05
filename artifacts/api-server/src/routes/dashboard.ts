import { Router, type IRouter } from "express";
import { sql } from "drizzle-orm";
import { db, contractsTable } from "@workspace/db";

const router: IRouter = Router();

function toNum(v: unknown): number {
  return Number(v ?? 0);
}

router.get("/dashboard/summary", async (req, res): Promise<void> => {
  const rows = await db.select().from(contractsTable);

  const totalContracts = rows.length;
  const totalContractValue = rows.reduce((s, r) => s + toNum(r.contractValue), 0);
  const totalBudget = rows.reduce((s, r) => s + toNum(r.budgetAmount), 0);
  const totalActualSpend = rows.reduce((s, r) => s + toNum(r.actualSpend), 0);
  const totalCommittedSpend = rows.reduce((s, r) => s + toNum(r.committedSpend), 0);
  const totalForecastedSpend = rows.reduce((s, r) => s + toNum(r.forecastedSpend), 0);
  const totalVariance = totalBudget - totalActualSpend;
  const overallVariancePercent = totalBudget !== 0 ? (totalVariance / totalBudget) * 100 : 0;

  const today = new Date().toISOString().split("T")[0];
  const activeContracts = rows.filter((r) => r.status === "active").length;
  const completedContracts = rows.filter((r) => r.status === "completed").length;
  const overdueContracts = rows.filter(
    (r) => r.endDate && r.endDate < today && r.status === "active"
  ).length;
  const contractsOverBudget = rows.filter(
    (r) => toNum(r.actualSpend) > toNum(r.budgetAmount)
  ).length;

  res.json({
    totalContracts,
    totalContractValue,
    totalBudget,
    totalActualSpend,
    totalCommittedSpend,
    totalForecastedSpend,
    totalVariance,
    overallVariancePercent,
    activeContracts,
    completedContracts,
    overdueContracts,
    contractsOverBudget,
  });
});

router.get("/dashboard/by-status", async (req, res): Promise<void> => {
  const rows = await db.select().from(contractsTable);

  const grouped: Record<string, { count: number; totalValue: number; totalBudget: number; totalActual: number }> = {};
  for (const r of rows) {
    const s = r.status;
    if (!grouped[s]) grouped[s] = { count: 0, totalValue: 0, totalBudget: 0, totalActual: 0 };
    grouped[s].count++;
    grouped[s].totalValue += toNum(r.contractValue);
    grouped[s].totalBudget += toNum(r.budgetAmount);
    grouped[s].totalActual += toNum(r.actualSpend);
  }

  res.json(
    Object.entries(grouped).map(([status, data]) => ({ status, ...data }))
  );
});

router.get("/dashboard/by-type", async (req, res): Promise<void> => {
  const rows = await db.select().from(contractsTable);

  const grouped: Record<string, { count: number; totalValue: number; totalBudget: number; totalActual: number }> = {};
  for (const r of rows) {
    const t = r.contractType;
    if (!grouped[t]) grouped[t] = { count: 0, totalValue: 0, totalBudget: 0, totalActual: 0 };
    grouped[t].count++;
    grouped[t].totalValue += toNum(r.contractValue);
    grouped[t].totalBudget += toNum(r.budgetAmount);
    grouped[t].totalActual += toNum(r.actualSpend);
  }

  res.json(
    Object.entries(grouped).map(([contractType, data]) => ({ contractType, ...data }))
  );
});

router.get("/dashboard/variance-trend", async (req, res): Promise<void> => {
  const rows = await db.select().from(contractsTable);

  // Group by month based on createdAt
  const monthMap: Record<string, { budget: number; actual: number }> = {};
  for (const r of rows) {
    const d = new Date(r.createdAt);
    const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    if (!monthMap[month]) monthMap[month] = { budget: 0, actual: 0 };
    monthMap[month].budget += toNum(r.budgetAmount);
    monthMap[month].actual += toNum(r.actualSpend);
  }

  const trend = Object.entries(monthMap)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, { budget, actual }]) => ({
      month,
      budget,
      actual,
      variance: budget - actual,
    }));

  res.json(trend);
});

router.get("/dashboard/top-contracts", async (req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(contractsTable)
    .orderBy(sql`${contractsTable.contractValue} DESC`)
    .limit(10);

  res.json(
    rows.map((r) => {
      const budget = toNum(r.budgetAmount);
      const actual = toNum(r.actualSpend);
      const variance = budget - actual;
      const variancePercent = budget !== 0 ? (variance / budget) * 100 : 0;
      return {
        id: r.id,
        contractName: r.contractName,
        clientVendor: r.clientVendor,
        contractValue: toNum(r.contractValue),
        budgetAmount: budget,
        actualSpend: actual,
        variance,
        variancePercent,
        status: r.status,
      };
    })
  );
});

export default router;
