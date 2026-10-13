import { eq } from "drizzle-orm";
import { db, contractsTable, mcsSheets } from "@workspace/db";

/**
 * The Fixed and Direct SoR Manpower Control Sheet stage: Draft → Finalised → Approved,
 * with Revise reopening an approved MCS as a new revision.
 *
 * Status lives in `contracts.mcsDocStatus` (blank = Draft). Finalise is the
 * MCS editor's Finalise button (POST /mcs/:sheetId/accept-claim); Approve and
 * Revise are POST /contracts/:id/mcs-stage/{approve,revise}. Support Services
 * has its own claim document and does not use these stages.
 *
 * An approved MCS is locked: every route that changes an MCS sheet, its
 * entries or its signature calls `assertMcsEditable` first. A finalised but
 * not yet approved MCS may still be edited, but any edit drops it back to
 * Draft, so what gets approved is always what was last finalised.
 */

export const MCS_FINALISED = "Finalised";
export const MCS_APPROVED = "Approved";

/**
 * Finalised, for the stage. "Pending Approval" is what accepting a Final
 * Claim set before the stage box existed, so those SRFs count as finalised
 * and can be approved without finalising again.
 */
export function isMcsFinalised(status: string | null | undefined): boolean {
  return status === MCS_FINALISED || status === "Pending Approval";
}

export class McsLockedError extends Error {
  constructor(revision: number) {
    super(
      `This Manpower Control Sheet${revision > 0 ? ` (R${revision})` : ""} is approved and locked. Click Revise to reopen it.`,
    );
    this.name = "McsLockedError";
  }
}

/** The SoR type governing an SRF — its parent contract's. */
export async function sorTypeOf(
  row: typeof contractsTable.$inferSelect,
): Promise<string | null> {
  if (!row.parentContractId) return row.sorType ?? null;
  const [parent] = await db
    .select({ sorType: contractsTable.sorType })
    .from(contractsTable)
    .where(eq(contractsTable.id, row.parentContractId));
  return parent?.sorType ?? row.sorType ?? null;
}

export async function usesMcsStage(
  row: typeof contractsTable.$inferSelect,
): Promise<boolean> {
  const type = await sorTypeOf(row);
  return type === "Fixed SoR" || type === "Direct SoR" || type === "Samur SOR";
}

/**
 * Throw McsLockedError if this SRF's MCS is approved; un-finalise it if it
 * is only finalised. A null contract id (a sheet not tied to an SRF) and
 * a Support Services SRF pass untouched.
 */
export async function assertMcsEditable(
  contractId: number | null | undefined,
): Promise<void> {
  if (!contractId) return;
  const [row] = await db
    .select()
    .from(contractsTable)
    .where(eq(contractsTable.id, contractId));
  if (!row || !(await usesMcsStage(row))) return;
  if (row.mcsDocStatus === MCS_APPROVED)
    throw new McsLockedError(row.mcsRevision ?? 0);
  if (isMcsFinalised(row.mcsDocStatus)) {
    await db
      .update(contractsTable)
      .set({ mcsDocStatus: null, mcsApproved: false, cwcApproval: null })
      .where(eq(contractsTable.id, row.id));
  }
}

/** assertMcsEditable for the SRF an MCS sheet belongs to. */
export async function assertSheetEditable(sheetId: number): Promise<void> {
  if (!Number.isFinite(sheetId)) return;
  const [sheet] = await db
    .select({ contractId: mcsSheets.contractId, claimSnapshot: mcsSheets.claimSnapshot })
    .from(mcsSheets)
    .where(eq(mcsSheets.id, sheetId));
  await assertMcsEditable(sheet?.contractId);
  if (sheet?.claimSnapshot && !sheet.claimSnapshot.dirty) {
    await db.update(mcsSheets)
      .set({ claimSnapshot: { ...sheet.claimSnapshot, dirty: true } })
      .where(eq(mcsSheets.id, sheetId));
  }
}

/** Answer an McsLockedError as 423, or report it was not one. */
export function handleMcsLocked(
  err: unknown,
  res: { status: (n: number) => { json: (b: unknown) => unknown } },
): boolean {
  if (!(err instanceof McsLockedError)) return false;
  res.status(423).json({ error: err.message, locked: true, kind: "mcs" });
  return true;
}
