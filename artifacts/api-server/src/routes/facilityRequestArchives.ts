import { and, eq, sql, type SQLWrapper } from "drizzle-orm";
import {
  db,
  facilityRequestArchivesTable as archives,
  facilityRequestDeletionAuthoritiesTable as authorities,
  type PublicUser,
} from "@workspace/db";
import { canWriteModule } from "@workspace/db/permissions";
import {
  FacilityWorkflowError,
  type FacilityExecutor,
} from "./facilityWorkflow";

export async function facilityArchiveReady(tx: FacilityExecutor = db) {
  const result = await tx.execute(
    sql`SELECT to_regclass('public.facility_request_archives') IS NOT NULL AND to_regclass('public.facility_request_deletion_authorities') IS NOT NULL AS ready`,
  );
  return result.rows[0]?.ready === true;
}
export async function canDeleteFacilityRequests(
  tx: FacilityExecutor,
  user: PublicUser,
) {
  if (
    !canWriteModule(user, "facility_management") ||
    !(await facilityArchiveReady(tx))
  )
    return false;
  const [grant] = await tx
    .select()
    .from(authorities)
    .where(and(eq(authorities.userId, user.id), eq(authorities.enabled, true)))
    .for("share");
  return (
    !!grant &&
    grant.userId !== grant.verifiedById &&
    !!grant.authorityReference.trim()
  );
}
// No reference to the additive tables is emitted before the migration exists.
export async function activeFacilityRequest(
  id: SQLWrapper,
  tx: FacilityExecutor = db,
) {
  return (await facilityArchiveReady(tx))
    ? sql`NOT EXISTS (SELECT 1 FROM facility_request_archives a WHERE a.submission_id = ${id} AND a.deleted)`
    : sql`true`;
}
export async function facilityArchiveFor(tx: FacilityExecutor, id: number) {
  if (!(await facilityArchiveReady(tx))) return null;
  const [row] = await tx
    .select()
    .from(archives)
    .where(and(eq(archives.submissionId, id), eq(archives.deleted, true)));
  return row ?? null;
}
export async function requireActiveFacilityRequest(
  tx: FacilityExecutor,
  id: number,
) {
  if (await facilityArchiveFor(tx, id))
    throw new FacilityWorkflowError(
      409,
      "This request is administratively deleted. Restore it before changing its workflow.",
    );
}
