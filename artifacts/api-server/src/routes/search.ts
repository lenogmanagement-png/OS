import { Router, type IRouter } from "express";
import { or, ilike, desc, sql, type SQL } from "drizzle-orm";
import {
  db,
  contractsTable,
  contactsTable,
  employeesTable,
  hseManpowerTable,
  hseRiskRegisterTable,
  incidentRegisterTable,
  usersTable,
  type PublicUser,
} from "@workspace/db";
import { requireAuth, hasModuleAccess } from "../middlewares/auth";

const router: IRouter = Router();

/**
 * Global search.
 *
 * Two rules shape this endpoint. It reaches across modules rather than only
 * contracts, and **it never returns a record the caller could not open by
 * navigating to it** — every group below is behind the same module check
 * that guards the page it links to. That second rule is why the queries are
 * assembled conditionally instead of being run and filtered afterwards: a
 * result the caller may not see should never be read out of the database in
 * the first place, so a row count or a match can't leak either.
 *
 * Results are grouped by kind. The client maps `kind` to a route — the
 * server deliberately doesn't emit URLs, so frontend routing stays in the
 * frontend.
 */

const PER_GROUP = 6;

type Hit = {
  kind: string;
  id: number;
  label: string;
  description: string | null;
  badge: string | null;
};

type Group = { key: string; label: string; hits: Hit[] };

/** Mirrors requireOperationOrSuperAdmin: the module grant, or the legacy
 * "everyone in Operation already had HSE" rule that predates grants. */
function canSeeHse(user: PublicUser): boolean {
  if (hasModuleAccess(user, "hse")) return true;
  return user.companyType === "lenog" && user.department === "Operation";
}

router.get("/search", requireAuth, async (req, res): Promise<void> => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (!q) {
    res.json({ groups: [] });
    return;
  }
  const user = req.user!;
  // Escape the LIKE metacharacters so a query containing % or _ searches for
  // those characters instead of matching everything.
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const match = (...cols: Parameters<typeof ilike>[0][]): SQL =>
    or(...cols.map((c) => ilike(c, like)))!;

  const groups: Group[] = [];

  /* ─── Contract Management ─────────────────────────────────────────── */
  if (hasModuleAccess(user, "contract_management")) {
    const rows = await db
      .select()
      .from(contractsTable)
      .where(
        match(
          contractsTable.ctrNumber,
          contractsTable.quotationNo,
          contractsTable.description,
          contractsTable.section,
          contractsTable.srfReference,
          contractsTable.poNo,
          contractsTable.requester,
          contractsTable.client,
        ),
      )
      .orderBy(desc(contractsTable.updatedAt))
      .limit(PER_GROUP * 2);

    // One query, two groups — master contracts and their SRF children live
    // in the same table (parentContractId decides which), and they open at
    // different routes.
    const contracts = rows.filter((r) => !r.parentContractId);
    const srfs = rows.filter((r) => r.parentContractId);

    if (contracts.length) {
      groups.push({
        key: "contract",
        label: "Contracts",
        hits: contracts.slice(0, PER_GROUP).map((r) => ({
          kind: "contract",
          id: r.id,
          label: r.ctrNumber || `#${r.id}`,
          description: r.description,
          badge: r.section,
        })),
      });
    }
    if (srfs.length) {
      groups.push({
        key: "srf",
        label: "SRF Records",
        hits: srfs.slice(0, PER_GROUP).map((r) => ({
          kind: "srf",
          id: r.id,
          label: r.quotationNo || r.srfReference || `#${r.id}`,
          description: r.description,
          badge: r.paymentStatus,
        })),
      });
    }

    const contacts = await db
      .select()
      .from(contactsTable)
      .where(
        match(
          contactsTable.fullName,
          contactsTable.email,
          contactsTable.position,
          contactsTable.department,
          contactsTable.section,
          contactsTable.phoneNumber,
        ),
      )
      .limit(PER_GROUP);
    if (contacts.length) {
      groups.push({
        key: "contact",
        label: "Contacts",
        hits: contacts.map((r) => ({
          kind: "contact",
          id: r.id,
          label: r.fullName,
          description: [r.position, r.department].filter(Boolean).join(" · ") || null,
          badge: r.section,
        })),
      });
    }
  }

  /* ─── HRMS ────────────────────────────────────────────────────────── */
  if (hasModuleAccess(user, "hrms")) {
    const rows = await db
      .select()
      .from(employeesTable)
      .where(
        match(
          employeesTable.fullName,
          employeesTable.empCode,
          employeesTable.position,
          employeesTable.email,
          employeesTable.location,
        ),
      )
      .limit(PER_GROUP);
    if (rows.length) {
      groups.push({
        key: "employee",
        label: "Employees",
        hits: rows.map((r) => ({
          kind: "employee",
          id: r.id,
          label: r.fullName,
          description:
            [r.empCode, r.position].filter(Boolean).join(" · ") || null,
          // Someone who has left still matches, but says so rather than
          // looking like current headcount.
          badge: r.exitDate ? "Former" : r.employmentType,
        })),
      });
    }
  }

  /* ─── HSE ─────────────────────────────────────────────────────────── */
  if (canSeeHse(user)) {
    // NRIC is searchable but never returned — HSE staff look people up by
    // IC, and the result only needs to identify the person by name.
    const manpower = await db
      .select()
      .from(hseManpowerTable)
      .where(
        match(
          hseManpowerTable.name,
          hseManpowerTable.nric,
          hseManpowerTable.position,
          hseManpowerTable.contractAttachedTo,
        ),
      )
      .limit(PER_GROUP);
    if (manpower.length) {
      groups.push({
        key: "hse_manpower",
        label: "HSE Manpower",
        hits: manpower.map((r) => ({
          kind: "hse_manpower",
          id: r.id,
          label: r.name,
          description:
            [r.position, r.contractAttachedTo].filter(Boolean).join(" · ") ||
            null,
          badge: r.specification,
        })),
      });
    }

    const risks = await db
      .select()
      .from(hseRiskRegisterTable)
      .where(
        match(
          hseRiskRegisterTable.ref,
          hseRiskRegisterTable.activity,
          hseRiskRegisterTable.hazard,
          hseRiskRegisterTable.owner,
        ),
      )
      .limit(PER_GROUP);
    if (risks.length) {
      groups.push({
        key: "risk",
        label: "Risk Register",
        hits: risks.map((r) => ({
          kind: "risk",
          id: r.id,
          label: `${r.ref} — ${r.activity}`,
          description: r.hazard,
          badge: r.status,
        })),
      });
    }

    const incidents = await db
      .select()
      .from(incidentRegisterTable)
      .where(
        match(
          incidentRegisterTable.referenceNo,
          incidentRegisterTable.incidentType,
          incidentRegisterTable.location,
          incidentRegisterTable.description,
          incidentRegisterTable.investigator,
        ),
      )
      .limit(PER_GROUP);
    if (incidents.length) {
      groups.push({
        key: "incident",
        label: "Incidents",
        hits: incidents.map((r) => ({
          kind: "incident",
          id: r.id,
          label: r.referenceNo || r.incidentType,
          description: `${r.location} — ${r.description}`,
          badge: r.severity,
        })),
      });
    }
  }

  /* ─── Accounts (super admin only) ─────────────────────────────────── */
  if (user.role === "super_admin") {
    const rows = await db
      .select()
      .from(usersTable)
      .where(
        match(
          usersTable.firstName,
          usersTable.lastName,
          usersTable.email,
          usersTable.position,
          sql`${usersTable.firstName} || ' ' || ${usersTable.lastName}`,
        ),
      )
      .limit(PER_GROUP);
    if (rows.length) {
      groups.push({
        key: "user",
        label: "Accounts",
        hits: rows.map((r) => ({
          kind: "user",
          id: r.id,
          label: `${r.firstName} ${r.lastName}`,
          description: r.email,
          badge: r.status,
        })),
      });
    }
  }

  res.json({ groups });
});

export default router;
