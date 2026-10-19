import { Router, type IRouter } from "express";
import { and, eq, isNull, sql } from "drizzle-orm";
import {
  db,
  contractsTable,
  manpowerTable,
  activityLogTable,
  supportServicesCostPlansTable as plans,
} from "@workspace/db";
import {
  SUPPORT_COST_CATEGORIES,
  emptySupportCostCategories,
  supportCostPlanInputSchema,
  type SupportCostCategories,
  type SupportServicesCostPlan,
} from "@workspace/db/support-services-cost-plans";
import { requireModule } from "../middlewares/auth";

const router: IRouter = Router();
const path = "/contracts/:contractId/support-services-cost-plan";
router.use(path, requireModule("contract_management"));

async function parentContract(value: string) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const [contract] = await db
    .select({
      id: contractsTable.id,
      parentContractId: contractsTable.parentContractId,
      sorType: contractsTable.sorType,
      ctrNumber: contractsTable.ctrNumber,
    })
    .from(contractsTable)
    .where(eq(contractsTable.id, id));
  return contract &&
    contract.parentContractId == null &&
    contract.sorType === "Support Services SoR"
    ? contract
    : null;
}

router.get(path, async (req, res): Promise<void> => {
  const contract = await parentContract(String(req.params.contractId));
  if (!contract) {
    res
      .status(404)
      .json({
        error:
          "Cost planning is available only for Support Services master contracts.",
      });
    return;
  }
  const [plan] = await db
    .select()
    .from(plans)
    .where(eq(plans.contractId, contract.id));
  res.json({
    contractId: contract.id,
    revision: plan?.revision ?? 0,
    categories: plan?.categories ?? emptySupportCostCategories(),
  } satisfies SupportServicesCostPlan);
});

router.put(path, async (req, res): Promise<void> => {
  const contract = await parentContract(String(req.params.contractId));
  if (!contract) {
    res
      .status(404)
      .json({
        error:
          "Cost planning is available only for Support Services master contracts.",
      });
    return;
  }
  const input = supportCostPlanInputSchema.safeParse(req.body);
  if (!input.success) {
    res
      .status(400)
      .json({ error: input.error.issues[0]?.message ?? "Invalid cost plan." });
    return;
  }
  const [previous] = await db
    .select()
    .from(plans)
    .where(eq(plans.contractId, contract.id));
  if ((previous?.revision ?? 0) !== input.data.revision) {
    res
      .status(409)
      .json({
        error:
          "This cost plan was updated by someone else. Reload the latest plan before saving.",
      });
    return;
  }
  const roster = await db
    .select({
      id: manpowerTable.id,
      name: manpowerTable.name,
      position: manpowerTable.position,
    })
    .from(manpowerTable)
    .where(
      and(
        eq(manpowerTable.contractId, contract.id),
        isNull(manpowerTable.discardedAt),
      ),
    );
  const byId = new Map(roster.map((row) => [row.id, row]));
  const categories = emptySupportCostCategories();
  for (const { key } of SUPPORT_COST_CATEGORIES) {
    const category = input.data.categories[key];
    const assigned = [];
    for (const id of category.manpowerIds) {
      const person = byId.get(id);
      // Preserve historical assignments if their roster row was since
      // discarded or deleted; a new assignment still requires this roster.
      const existing = previous?.categories[key]?.manpower.find(
        (person) => person.manpowerId === id,
      );
      if (!person && !existing) {
        res
          .status(400)
          .json({ error: "Choose manpower registered under this contract." });
        return;
      }
      assigned.push(
        person
          ? {
              manpowerId: person.id,
              name: person.name?.trim() || person.position,
              position: person.position,
            }
          : existing!,
      );
    }
    categories[key] = {
      checked: category.checked,
      price: category.price == null ? null : Number(category.price).toFixed(2),
      manpower: assigned,
    };
  }
  let saved;
  if (previous) {
    [saved] = await db
      .update(plans)
      .set({
        categories: categories as SupportCostCategories,
        revision: sql`${plans.revision} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(plans.contractId, contract.id),
          eq(plans.revision, input.data.revision),
        ),
      )
      .returning();
  } else {
    [saved] = await db
      .insert(plans)
      .values({ contractId: contract.id, categories, revision: 1 })
      .onConflictDoNothing()
      .returning();
  }
  if (!saved) {
    res
      .status(409)
      .json({
        error:
          "This cost plan was updated by someone else. Reload the latest plan before saving.",
      });
    return;
  }
  try {
    await db
      .insert(activityLogTable)
      .values({
        entityType: "contract",
        entityId: contract.id,
        entityLabel: contract.ctrNumber || `#${contract.id}`,
        action: "update",
        summary: "Updated Support Services cost plan",
      });
  } catch {
    /* Audit logging must not fail the saved plan. */
  }
  res.json({
    contractId: saved.contractId,
    revision: saved.revision,
    categories: saved.categories,
  } satisfies SupportServicesCostPlan);
});

export default router;
