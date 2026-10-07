import { Router, type IRouter, type Request } from "express";
import { and, asc, desc, eq, getTableColumns, isNull, ne } from "drizzle-orm";
import {
  db,
  activityLogTable,
  contractsTable,
  manpowerTable,
  manpowerPersonalDetailsTable,
  hrPotentialManpowerTable,
  POTENTIAL_MANPOWER_STEPS,
  type PotentialManpowerStep,
} from "@workspace/db";
import { requireModule } from "../middlewares/auth";

const router: IRouter = Router();

// Also what makes view-only stick: requireModule refuses writes from anyone
// holding this module read-only.
router.use("/hr/potential-manpower", requireModule("hr_administration"));

const STEP_KEYS = Object.keys(POTENTIAL_MANPOWER_STEPS) as PotentialManpowerStep[];
const STEP_LABELS: Record<PotentialManpowerStep, string> = {
  clientConfirmation: "Confirmation from Client",
  documentSubmission: "Document Submission",
  applicationForm: "Application Form",
  offerLetter: "Offer Letter",
  onboardStatus: "Onboard Status",
  confirmation: "Confirmation",
};
const TEXT_FIELDS = {
  name: { label: "Name", max: 200 },
  nric: { label: "NRIC", max: 50 },
  phone: { label: "Phone", max: 50 },
  position: { label: "Position", max: 200 },
  pic: { label: "PIC", max: 200 },
  remark: { label: "Remark", max: 2000 },
} as const;
type TextField = keyof typeof TEXT_FIELDS;

type Changes = Partial<
  Record<TextField, string | null> & {
    contractId: number | null;
    expectedStartDate: string | null;
    salary: string | null;
  } & Record<PotentialManpowerStep, string>
>;

/** Thrown inside the onboarding transaction to roll it back with a 409. */
class Conflict extends Error {}

/**
 * The fields a request may set, validated and normalised: blanks become null,
 * statuses must be on the list. Everything not listed here — the manpower
 * link, who confirmed and when — is the server's to write.
 */
function parseChanges(
  body: unknown,
): { ok: true; changes: Changes } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Expected a JSON body" };
  const b = body as Record<string, unknown>;
  const changes: Changes = {};

  for (const key of Object.keys(TEXT_FIELDS) as TextField[]) {
    if (!(key in b)) continue;
    const raw = b[key];
    if (raw != null && typeof raw !== "string")
      return { ok: false, error: `${TEXT_FIELDS[key].label} must be text` };
    const text = (raw ?? "").trim();
    if (text.length > TEXT_FIELDS[key].max)
      return {
        ok: false,
        error: `${TEXT_FIELDS[key].label} can be at most ${TEXT_FIELDS[key].max} characters`,
      };
    changes[key] = text === "" ? null : text;
  }

  if ("contractId" in b) {
    const raw = b["contractId"];
    if (raw == null || raw === "") changes.contractId = null;
    else {
      const n = Number(raw);
      if (!Number.isInteger(n) || n <= 0) return { ok: false, error: "Invalid contract" };
      changes.contractId = n;
    }
  }

  if ("expectedStartDate" in b) {
    const raw = b["expectedStartDate"];
    if (raw == null || raw === "") changes.expectedStartDate = null;
    else if (!isCalendarDate(raw))
      return { ok: false, error: "Expected start date must be a real date (YYYY-MM-DD)" };
    else changes.expectedStartDate = raw;
  }

  if ("salary" in b) {
    // Taken as typed — "3500", "3,500.00", "RM 3,500" — and stored as the
    // numeric column's own two-decimal string, so the locked-row comparison
    // below sees "3500" and "3500.00" as the same amount.
    const raw = b["salary"];
    const text =
      typeof raw === "number"
        ? String(raw)
        : typeof raw === "string"
          ? raw.trim().replace(/^RM/i, "").replace(/[,\s]/g, "")
          : null;
    if (raw == null || text === "") changes.salary = null;
    else {
      const amount = text == null ? NaN : Number(text);
      if (!Number.isFinite(amount) || amount < 0 || amount >= 1e9)
        return { ok: false, error: "Basic salary must be an amount in RM, e.g. 3500 or 3,500.00" };
      changes.salary = amount.toFixed(2);
    }
  }

  for (const key of STEP_KEYS) {
    if (!(key in b)) continue;
    const allowed = POTENTIAL_MANPOWER_STEPS[key] as readonly string[];
    if (typeof b[key] !== "string" || !allowed.includes(b[key] as string))
      return {
        ok: false,
        error: `${STEP_LABELS[key]} must be one of: ${allowed.join(", ")}`,
      };
    changes[key] = b[key] as string;
  }

  return { ok: true, changes };
}

/** YYYY-MM-DD naming a day that exists — Date.parse alone lets 30 Feb through. */
function isCalendarDate(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

function actorName(req: Request): string | null {
  return [req.user?.firstName, req.user?.lastName].filter(Boolean).join(" ") || null;
}

/** A master contract — where Active Manpower lives — or null. */
async function masterContract(id: number) {
  const [row] = await db
    .select({
      id: contractsTable.id,
      ctrNumber: contractsTable.ctrNumber,
      cancelled: contractsTable.cancelled,
    })
    .from(contractsTable)
    .where(and(eq(contractsTable.id, id), isNull(contractsTable.parentContractId)));
  return row ?? null;
}

/** Candidates with what the page needs to name their contract. */
function selectRows() {
  return db
    .select({
      ...getTableColumns(hrPotentialManpowerTable),
      contractCtrNumber: contractsTable.ctrNumber,
      contractPlant: contractsTable.plant,
      contractSubLocation: contractsTable.subLocation,
      contractDescription: contractsTable.description,
    })
    .from(hrPotentialManpowerTable)
    .leftJoin(contractsTable, eq(contractsTable.id, hrPotentialManpowerTable.contractId));
}

async function readOne(id: number) {
  const [row] = await selectRows().where(eq(hrPotentialManpowerTable.id, id));
  return row ?? null;
}

/** `GET /api/hr/potential-manpower` — every candidate, newest first. */
router.get("/hr/potential-manpower", async (_req, res): Promise<void> => {
  res.json(
    await selectRows().orderBy(
      desc(hrPotentialManpowerTable.createdAt),
      desc(hrPotentialManpowerTable.id),
    ),
  );
});

/**
 * `GET /api/hr/potential-manpower/contracts` — what a candidate can be meant
 * for: master contracts, where Active Manpower lives. Cancelled ones come back
 * flagged so a candidate already pointing at one still reads correctly; the
 * page doesn't offer them for new picks.
 */
router.get("/hr/potential-manpower/contracts", async (_req, res): Promise<void> => {
  res.json(
    await db
      .select({
        id: contractsTable.id,
        ctrNumber: contractsTable.ctrNumber,
        plant: contractsTable.plant,
        subLocation: contractsTable.subLocation,
        description: contractsTable.description,
        cancelled: contractsTable.cancelled,
      })
      .from(contractsTable)
      .where(isNull(contractsTable.parentContractId))
      .orderBy(asc(contractsTable.ctrNumber)),
  );
});

/** `POST /api/hr/potential-manpower` — add a candidate. Never confirms. */
router.post("/hr/potential-manpower", async (req, res): Promise<void> => {
  const parsed = parseChanges(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const { changes } = parsed;
  if (!changes.name) {
    res.status(400).json({ error: "Name is required" });
    return;
  }
  if (changes.confirmation === "Confirmed") {
    res.status(400).json({
      error: "Add the candidate first — setting Confirmation to Confirmed is what onboards them.",
    });
    return;
  }
  if (changes.contractId != null && !(await masterContract(changes.contractId))) {
    res.status(400).json({ error: "That contract doesn't exist" });
    return;
  }
  const [row] = await db
    .insert(hrPotentialManpowerTable)
    .values({ ...changes, name: changes.name, createdByName: actorName(req) })
    .returning({ id: hrPotentialManpowerTable.id });
  res.status(201).json(await readOne(row.id));
});

/**
 * `PATCH /api/hr/potential-manpower/:id` — inline edits from the table.
 *
 * Moving Confirmation to "Confirmed" is the onboarding: in one transaction it
 * creates the worker on the candidate's contract (`manpower`, status Active,
 * with the expected start date as their contract start and the basic salary
 * as theirs), carries the phone number into the worker's personal details,
 * and links the two. It is one
 * way. Once a worker exists they are edited — or removed — on the contract,
 * so a confirmed candidate refuses every change but its PIC and remark.
 *
 * HR confirming is deliberately allowed to add a worker to a contract even
 * though `POST /contracts/:id/manpower` is contract-super-admin only: that is
 * what this module was asked to do. Each onboarding is written to the
 * contract's activity log so the contract side can see who added whom.
 */
router.patch("/hr/potential-manpower/:id", async (req, res): Promise<void> => {
  const id = Number(req.params["id"]);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const parsed = parseChanges(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const { changes } = parsed;

  const [existing] = await db
    .select()
    .from(hrPotentialManpowerTable)
    .where(eq(hrPotentialManpowerTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Candidate not found" });
    return;
  }

  if (existing.confirmation === "Confirmed") {
    const blocked = (Object.keys(changes) as (keyof Changes)[]).filter(
      (k) => k !== "pic" && k !== "remark" && changes[k] !== existing[k],
    );
    if (blocked.length > 0) {
      res.status(409).json({
        error:
          "This candidate is already onboarded. Edit the worker on their contract's Active Manpower list instead.",
      });
      return;
    }
  }

  // Merged before validating, as the other PATCH handlers do, so a partial
  // update is checked against the whole record.
  const merged = { ...existing, ...changes };
  if (!merged.name) {
    res.status(400).json({ error: "Name is required" });
    return;
  }
  if (
    changes.contractId != null &&
    changes.contractId !== existing.contractId &&
    !(await masterContract(changes.contractId))
  ) {
    res.status(400).json({ error: "That contract doesn't exist" });
    return;
  }

  const confirming =
    existing.confirmation !== "Confirmed" && merged.confirmation === "Confirmed";
  if (!confirming) {
    if (Object.keys(changes).length > 0)
      await db
        .update(hrPotentialManpowerTable)
        .set({ ...changes, name: merged.name })
        .where(eq(hrPotentialManpowerTable.id, id));
    res.json(await readOne(id));
    return;
  }

  // ── Onboarding ──
  if (merged.contractId == null) {
    res.status(400).json({ error: "Pick the contract they're joining before confirming." });
    return;
  }
  if (!merged.position) {
    res.status(400).json({
      error: "Enter their position before confirming — the contract's manpower list needs one.",
    });
    return;
  }
  const contract = await masterContract(merged.contractId);
  if (!contract) {
    res.status(400).json({ error: "Their contract no longer exists. Pick another one." });
    return;
  }
  if (contract.cancelled) {
    res.status(400).json({ error: "Their contract is cancelled. Pick another one." });
    return;
  }

  // The same person twice on one contract is almost certainly a double entry.
  const icDigits = merged.nric?.replace(/\D/g, "") ?? "";
  if (icDigits) {
    const onContract = await db
      .select({ name: manpowerTable.name, nric: manpowerTable.nric })
      .from(manpowerTable)
      .where(
        and(eq(manpowerTable.contractId, contract.id), isNull(manpowerTable.discardedAt)),
      );
    const dupe = onContract.find((m) => (m.nric ?? "").replace(/\D/g, "") === icDigits);
    if (dupe) {
      res.status(409).json({
        error: `${dupe.name || "Someone"} with this IC is already on ${contract.ctrNumber ?? "that contract"}'s Active Manpower list.`,
      });
      return;
    }
  }

  const by = actorName(req);
  const name = merged.name;
  try {
    await db.transaction(async (tx) => {
      const [worker] = await tx
        .insert(manpowerTable)
        .values({
          contractId: contract.id,
          name,
          nric: merged.nric,
          position: merged.position!,
          salary: merged.salary,
          contractStartDate: merged.expectedStartDate,
          status: "Active",
        })
        .returning({ id: manpowerTable.id });
      if (merged.phone) {
        await tx.insert(manpowerPersonalDetailsTable).values({
          manpowerId: worker.id,
          fullName: name,
          icPassportNo: merged.nric,
          telephoneNumber: merged.phone,
        });
      }
      // Guarded on the status, so two people confirming at once cannot both
      // create a worker: the second finds nothing to update and rolls back.
      const updated = await tx
        .update(hrPotentialManpowerTable)
        .set({
          ...changes,
          name,
          manpowerId: worker.id,
          confirmedAt: new Date(),
          confirmedByName: by,
        })
        .where(
          and(
            eq(hrPotentialManpowerTable.id, id),
            ne(hrPotentialManpowerTable.confirmation, "Confirmed"),
          ),
        )
        .returning({ id: hrPotentialManpowerTable.id });
      if (updated.length === 0) throw new Conflict("This candidate was confirmed a moment ago.");
    });
  } catch (err) {
    if (err instanceof Conflict) {
      res.status(409).json({ error: err.message });
      return;
    }
    throw err;
  }

  try {
    await db.insert(activityLogTable).values({
      entityType: "contract",
      entityId: contract.id,
      entityLabel: contract.ctrNumber ?? `#${contract.id}`,
      action: "updated",
      summary: `Manpower onboarded from Potential Manpower: ${merged.name} (${merged.position})`,
      actor: by,
    });
  } catch {
    // Activity logging must never fail the operation it records.
  }

  res.json(await readOne(id));
});

/**
 * `DELETE /api/hr/potential-manpower/:id` — for a candidate added by mistake.
 * One who is not going ahead is set to Withdrawn instead, which keeps the
 * record; an onboarded one cannot be deleted at all, because it is the record
 * of how a worker on a contract was brought on.
 */
router.delete("/hr/potential-manpower/:id", async (req, res): Promise<void> => {
  const id = Number(req.params["id"]);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select({ confirmation: hrPotentialManpowerTable.confirmation })
    .from(hrPotentialManpowerTable)
    .where(eq(hrPotentialManpowerTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Candidate not found" });
    return;
  }
  if (existing.confirmation === "Confirmed") {
    res.status(409).json({ error: "An onboarded candidate can't be deleted — it records how the worker was brought on." });
    return;
  }
  await db.delete(hrPotentialManpowerTable).where(eq(hrPotentialManpowerTable.id, id));
  res.status(204).end();
});

export default router;
