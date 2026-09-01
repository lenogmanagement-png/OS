/**
 * Seeds three dummy master contracts — one per SoR type — each with ten SRFs,
 * into a **development** database, so the Analysis tab (and the Manhours per
 * Month chart in particular) has something to be tested against.
 *
 * ─── Everything it writes is invented ────────────────────────────────────
 *
 * Dropped into a live system these rows appear in the contracts list, the
 * dashboards, the ACV rollups and the Contract Management alerts. They are
 * marked so they can always be told apart and removed: every CTR number
 * starts with CTR-DEV- and every description starts with "DEV DUMMY".
 *
 * Guards, defaulting to local-only:
 *
 *   1. CONTRACT_SEED_CONFIRM=yes — always required.
 *   2. DATABASE_URL must point at localhost / 127.0.0.1, and the target must
 *      have no rows in `users` — UNLESS CONTRACT_SEED_ALLOW_REMOTE=yes.
 *
 * Local run:
 *
 *   DATABASE_URL=postgresql://dev@localhost:5432/contracts_dev \
 *   CONTRACT_SEED_CONFIRM=yes \
 *   pnpm --filter @workspace/scripts run seed:contracts-dev
 *
 * Remove everything it wrote, wherever it wrote it:
 *
 *   CONTRACT_SEED_CONFIRM=yes CONTRACT_SEED_ALLOW_REMOTE=yes \
 *   CONTRACT_SEED_CLEANUP=yes \
 *   pnpm --filter @workspace/scripts run seed:contracts-dev
 *
 * Re-running deletes only what a previous run of this script created (matched
 * on the CTR number prefix below) before writing again, so it is safe to run
 * repeatedly and leaves nothing else behind.
 *
 * What each contract exercises, which is the point of having three:
 *
 *   Fixed SoR            — invoice lines in Day / Month / Hours, the
 *                          durationUnit path.
 *   Support Services SoR — Basic Salary + OT lines in RM, the path that works
 *                          hours back out of money.
 *   Direct SoR           — MCS sheets and timesheet entries, the path that
 *                          ignores the invoice and reads the timesheet.
 *
 * Dates are spread over six months so the chart has a line rather than a dot,
 * and SRFs are tagged across four sections so the section filter has
 * something to segregate.
 */
import { sql, inArray, eq } from "drizzle-orm";
import {
  db,
  contractsTable,
  manpowerProposalsTable,
  manpowerTable,
  mcsSheets,
  timesheetEntries,
} from "@workspace/db";

// ─── Guards ────────────────────────────────────────────────────────────────

function refuse(reason: string): never {
  console.error(`\nRefusing to seed: ${reason}\n`);
  process.exit(1);
}

const url =
  process.env["APP_DATABASE_URL"] ?? process.env["DATABASE_URL"] ?? "";
if (!url) refuse("Neither APP_DATABASE_URL nor DATABASE_URL is set.");

let host: string;
try {
  host = new URL(url).hostname;
} catch {
  refuse("DATABASE_URL could not be parsed.");
}

if (process.env["CONTRACT_SEED_CONFIRM"] !== "yes") {
  refuse(
    "CONTRACT_SEED_CONFIRM=yes is required to confirm you mean to write data.",
  );
}

/**
 * The escape hatch, used once deliberately.
 *
 * This deployment has no separate development database — the Replit dev app
 * and the published app share one — so there was no way to get test data in
 * front of the Analysis tab without writing to the live system. That was an
 * explicit decision, made knowing the rows would be visible to everyone.
 *
 * It stays opt-in and loud. Without it the two guards below hold, and this
 * script is a local-only tool again.
 */
const ALLOW_REMOTE = process.env["CONTRACT_SEED_ALLOW_REMOTE"] === "yes";

/** Delete a previous run's rows and stop, writing nothing new. */
const CLEANUP_ONLY = process.env["CONTRACT_SEED_CLEANUP"] === "yes";

const rowsOf = (r: any) => (r.rows ?? r) as any[];

if (!ALLOW_REMOTE) {
  if (host !== "localhost" && host !== "127.0.0.1") {
    refuse(
      `DATABASE_URL points at "${host}", not localhost. Set ` +
        `CONTRACT_SEED_ALLOW_REMOTE=yes only if you intend to write dummy ` +
        `data into a real system and can remove it afterwards.`,
    );
  }
  const [userCount] = rowsOf(
    await db.execute(sql`SELECT count(*)::int AS n FROM users`),
  );
  if ((userCount?.n ?? 0) > 0) {
    refuse(
      `the target database has ${userCount.n} row(s) in "users". A development ` +
        `database should have none — this looks like a real system.`,
    );
  }
} else {
  console.warn(
    `\n!! Writing to "${host}" — NOT a local database.\n` +
      `!! Every row is prefixed "${"CTR-DEV-"}" and described "DEV DUMMY".\n` +
      `!! Remove it with: CONTRACT_SEED_CONFIRM=yes CONTRACT_SEED_ALLOW_REMOTE=yes \\\n` +
      `!!                 CONTRACT_SEED_CLEANUP=yes pnpm --filter @workspace/scripts run seed:contracts-dev\n`,
  );
}

// ─── Shape of the dataset ──────────────────────────────────────────────────

/** Every row this script writes carries this, and only this script's rows do. */
const CTR_PREFIX = "CTR-DEV-";

const SECTIONS = [
  { name: "Mechanical", ctrCode: `${CTR_PREFIX}MECH`, attentionTo: "Zailin" },
  { name: "Electrical", ctrCode: `${CTR_PREFIX}ELEC`, attentionTo: "Yakim" },
  { name: "Instrument", ctrCode: `${CTR_PREFIX}INST`, attentionTo: "Zaidi" },
  { name: "Rotating", ctrCode: `${CTR_PREFIX}ROTA`, attentionTo: "Hafiz" },
];

const WORKERS = [
  "Ahmad Zaki",
  "Lim Wei Sheng",
  "Rajesh Kumar",
  "Nurul Aina",
  "Faizal Rahman",
];

const POSITIONS = [
  "Electrical Technician",
  "Mechanical Fitter",
  "Instrument Technician",
  "Rotating Equipment Tech",
];

/**
 * Six consecutive months ending with the current one, oldest first.
 *
 * Anchored to today rather than hard-coded so the seeded data always lands in
 * the window the Analysis tab's year/month filters default to, however long
 * from now it is run.
 */
const MONTHS = (() => {
  const now = new Date();
  return Array.from({ length: 6 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
    return { year: d.getFullYear(), month: d.getMonth() + 1 };
  });
})();

const pad = (n: number) => String(n).padStart(2, "0");
const dateStr = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const lastDay = (y: number, m: number) => new Date(y, m, 0).getDate();

type SorType = "Fixed SoR" | "Support Services SoR" | "Direct SoR";

const CONTRACTS: {
  sorType: SorType;
  ctrNumber: string;
  description: string;
  acv: string;
}[] = [
  {
    sorType: "Fixed SoR",
    ctrNumber: `${CTR_PREFIX}FIXED`,
    description: "DEV DUMMY — Fixed SoR maintenance contract",
    acv: "3500000.00",
  },
  {
    sorType: "Support Services SoR",
    ctrNumber: `${CTR_PREFIX}SUPPORT`,
    description: "DEV DUMMY — Support Services manpower contract",
    acv: "2800000.00",
  },
  {
    sorType: "Direct SoR",
    ctrNumber: `${CTR_PREFIX}DIRECT`,
    description: "DEV DUMMY — Direct SoR call-out contract",
    acv: "1900000.00",
  },
];

// ─── Clean out a previous run ──────────────────────────────────────────────

// Both the masters and their SRFs carry a CTR_PREFIX number — the SRFs get
// the section's CTR Code, which shares the prefix — so this one query finds
// the whole set. Children of those masters are added too, in case an SRF was
// re-tagged to a section whose code no longer carries the prefix.
const previous = await db
  .select({ id: contractsTable.id })
  .from(contractsTable)
  .where(sql`${contractsTable.ctrNumber} LIKE ${CTR_PREFIX + "%"}`);

if (previous.length > 0) {
  const seedIds = previous.map((p) => p.id);
  const children = await db
    .select({ id: contractsTable.id })
    .from(contractsTable)
    .where(inArray(contractsTable.parentContractId, seedIds));
  const allIds = Array.from(new Set([...seedIds, ...children.map((c) => c.id)]));

  const sheets = await db
    .select({ id: mcsSheets.id })
    .from(mcsSheets)
    .where(inArray(mcsSheets.contractId, allIds));
  if (sheets.length > 0) {
    await db.delete(timesheetEntries).where(
      inArray(
        timesheetEntries.mcsSheetId,
        sheets.map((s) => s.id),
      ),
    );
    await db.delete(mcsSheets).where(inArray(mcsSheets.contractId, allIds));
  }
  await db
    .delete(manpowerProposalsTable)
    .where(inArray(manpowerProposalsTable.contractId, allIds));
  await db.delete(manpowerTable).where(inArray(manpowerTable.contractId, allIds));
  await db.delete(contractsTable).where(inArray(contractsTable.id, allIds));
  console.log(`Removed ${allIds.length} contract row(s) from a previous seed run.`);
} else {
  console.log("Nothing from a previous seed run to remove.");
}

if (CLEANUP_ONLY) {
  console.log("Cleanup only — nothing written.\n");
  process.exit(0);
}

// ─── Write ─────────────────────────────────────────────────────────────────

/** A proposal row needs these regardless of which fields the chart reads. */
function invoiceLine(
  contractId: number,
  o: {
    workerName: string;
    position: string;
    rateType: string;
    qty: number;
    duration: number;
    durationUnit: string;
    unitPrice: number;
  },
) {
  return {
    contractId,
    category: "invoice",
    workerName: o.workerName,
    parentPosition: o.position,
    position: o.position,
    contractItem: o.position,
    contractItemRate: String(o.unitPrice),
    rateType: o.rateType,
    qty: String(o.qty),
    uom: "Pax",
    duration: String(o.duration),
    durationUnit: o.durationUnit,
    unitPrice: String(o.unitPrice),
    totalAmount: String(o.qty * o.duration * o.unitPrice),
  };
}

let totalSrfs = 0;
let totalLines = 0;
let totalEntries = 0;

for (const spec of CONTRACTS) {
  const [parent] = await db
    .insert(contractsTable)
    .values({
      ctrNumber: spec.ctrNumber,
      quotationNo: "",
      srfReference: spec.ctrNumber,
      description: spec.description,
      sorType: spec.sorType,
      plant: "P1",
      client: "PETRONAS CHEMICALS METHANOL SDN BHD",
      clientAddress:
        "Kawasan Perindustrian Rancha-Rancha,\nP.O. Box 80079,\n87010, Federal Territory Labuan",
      contractorName: "LENOG SDN BHD",
      sectionsV2: SECTIONS,
      paymentTermDays: 30,
      acv: spec.acv,
      contractStartDate: dateStr(MONTHS[0]!.year, MONTHS[0]!.month, 1),
      contractEndDate: dateStr(
        MONTHS[5]!.year,
        MONTHS[5]!.month,
        lastDay(MONTHS[5]!.year, MONTHS[5]!.month),
      ),
    })
    .returning();

  // A small active roster, so the PO-coverage alerts have something to read.
  await db.insert(manpowerTable).values(
    WORKERS.map((name, i) => ({
      contractId: parent!.id,
      name,
      nric: `9${pad(i + 1)}0101-14-${5000 + i}`,
      position: POSITIONS[i % POSITIONS.length]!,
      status: "Active",
      salary: String(3200 + i * 250),
      basicCosting: "0.15",
    })),
  );

  for (let n = 0; n < 10; n++) {
    // Ten SRFs spread over the six months — the first four months carry two
    // each, so the line has a shape rather than a flat step.
    const m = MONTHS[Math.min(MONTHS.length - 1, Math.floor(n / 2))]!;
    const section = SECTIONS[n % SECTIONS.length]!;
    const worker = WORKERS[n % WORKERS.length]!;
    const position = POSITIONS[n % POSITIONS.length]!;
    const startDay = 1 + (n % 3) * 5;
    const endDay = Math.min(lastDay(m.year, m.month), startDay + 20);
    const invoiceAmount = 18000 + n * 1450;

    const [srf] = await db
      .insert(contractsTable)
      .values({
        parentContractId: parent!.id,
        ctrNumber: section.ctrCode,
        runningNumber: String(n + 1),
        srfReference: `${spec.ctrNumber}-SRF-${pad(n + 1)}`,
        quotationNo: `${spec.ctrNumber}-QT-${pad(n + 1)}`,
        quotationValue: String(invoiceAmount + 2000),
        quotationDate: dateStr(m.year, m.month, 2),
        quotationAttention: section.attentionTo,
        description: `DEV DUMMY — ${position} works, ${section.name}`,
        section: section.name,
        // "Monthly Manpower" on part of the set so the PO/SRF tracker and the
        // manpower PO alerts have matching rows to find.
        type: n % 2 === 0 ? "Monthly Manpower" : "Manpower Supply",
        jobType: ["E-Work", "Unplanned", "LAP", "Turnaround"][n % 4]!,
        plant: "P1",
        client: "PETRONAS CHEMICALS METHANOL SDN BHD",
        contractorName: "LENOG SDN BHD",
        manpowerRows: [{ position, name: worker, pax: 1, otEstimation: true }],
        srfDate: dateStr(m.year, m.month, 1),
        dateStart: dateStr(m.year, m.month, startDay),
        dateEnd: dateStr(m.year, m.month, endDay),
        jobCompleted: "Yes",
        // Two of the ten deliberately have no PO, so "pending PO" states and
        // the manpower PO alert are reachable.
        poNo: n < 8 ? `PO-DEV-${pad(n + 1)}` : null,
        poDate: n < 8 ? dateStr(m.year, m.month, 3) : null,
        poValue: n < 8 ? String(invoiceAmount + 1000) : null,
        invoiceNo: `INV-DEV-${pad(n + 1)}`,
        invoiceDate: dateStr(m.year, m.month, endDay),
        invoiceAmount: String(invoiceAmount),
        mcsDocStatus: "Approved",
        cwcApproval: "Yes",
        // Two left short of Complete and already past their end date, so the
        // Pending Closure card and its alert have something to count.
        srfSubmission: n < 8 ? "Complete" : "Pending Invoice",
        scSubmissionDate: n < 6 ? dateStr(m.year, m.month, endDay) : null,
        paymentStatus: n < 5 ? "Received Payment" : "Sent for Payment",
        cancelled: false,
      })
      .returning();
    totalSrfs++;

    if (spec.sorType === "Fixed SoR") {
      // All three durationUnits, so each branch of the conversion is covered.
      const lines = [
        {
          workerName: worker,
          position,
          rateType: "Daily Normal",
          qty: 2,
          duration: 18 + (n % 4),
          durationUnit: "Day",
          unitPrice: 210,
        },
        {
          workerName: worker,
          position,
          rateType: "Month",
          qty: 1,
          duration: 1,
          durationUnit: "Month",
          unitPrice: 5200,
        },
        {
          workerName: worker,
          position,
          rateType: "OT Normal",
          qty: 1,
          duration: 12 + (n % 6) * 2,
          durationUnit: "Hours",
          unitPrice: 32,
        },
        {
          workerName: worker,
          position,
          rateType: "OT Sun/PH",
          qty: 1,
          duration: 6 + (n % 3) * 2,
          durationUnit: "Hours",
          unitPrice: 44,
        },
      ];
      await db
        .insert(manpowerProposalsTable)
        .values(lines.map((l) => invoiceLine(srf!.id, l)));
      totalLines += lines.length;
    } else if (spec.sorType === "Support Services SoR") {
      // Basic Salary is a month of wage; the OT lines are amounts in RM that
      // the manhour calculation divides back into hours at 1.5× / 2.0×.
      const salary = 3600 + (n % 5) * 300;
      const lines = [
        {
          workerName: worker,
          position,
          rateType: "Basic Salary",
          qty: 1,
          duration: 1,
          durationUnit: "RM/Month",
          unitPrice: salary,
        },
        {
          workerName: worker,
          position,
          rateType: "Monthly Management Fee",
          qty: 1,
          duration: 1,
          durationUnit: "Month",
          unitPrice: 450,
        },
        {
          workerName: worker,
          position,
          rateType: "Normal OT Hours",
          qty: 1,
          duration: 1,
          durationUnit: "RM/Month",
          // ≈ (salary/208 × 1.5) × the hours below, so the chart should read
          // back roughly this many OT hours.
          unitPrice: Math.round((salary / 208) * 1.5 * (14 + (n % 5) * 3)),
        },
        {
          workerName: worker,
          position,
          rateType: "Sun/PH OT Hours",
          qty: 1,
          duration: 1,
          durationUnit: "RM/Month",
          unitPrice: Math.round((salary / 208) * 2.0 * (6 + (n % 4) * 2)),
        },
      ];
      await db
        .insert(manpowerProposalsTable)
        .values(lines.map((l) => invoiceLine(srf!.id, l)));
      totalLines += lines.length;
    } else {
      // Direct SoR reads the MCS, not the invoice — but it still gets invoice
      // lines, so a wrong branch would show up as an obviously wrong total
      // rather than as an empty chart.
      await db.insert(manpowerProposalsTable).values([
        invoiceLine(srf!.id, {
          workerName: worker,
          position,
          rateType: "Daily Normal",
          qty: 1,
          duration: 20,
          durationUnit: "Day",
          unitPrice: 240,
        }),
      ]);
      totalLines++;

      const [sheet] = await db
        .insert(mcsSheets)
        .values({
          contractId: srf!.id,
          month: m.month,
          year: m.year,
          title: `DEV DUMMY MCS — ${spec.ctrNumber}-SRF-${pad(n + 1)}`,
        })
        .returning();

      // Two workers per sheet, each with a run of full 8h days plus OT.
      for (const [w, workerName] of [worker, WORKERS[(n + 1) % WORKERS.length]!]
        .map((x, i) => [i, x] as const)) {
        const entry: Record<string, unknown> = {
          mcsSheetId: sheet!.id,
          workerName,
          position,
          month: m.month,
          year: m.year,
        };
        const workedDays = 16 + ((n + w) % 6);
        for (let d = 1; d <= workedDays; d++) {
          entry[`day${d}Normal`] = "8.00";
          if (d % 4 === 0) entry[`day${d}Ot`] = "3.00";
          if (d % 7 === 0) entry[`day${d}SunPh`] = "4.00";
        }
        await db.insert(timesheetEntries).values(entry as any);
        totalEntries++;
      }
    }
  }

  console.log(`  ${spec.sorType.padEnd(22)} ${spec.ctrNumber}  (id ${parent!.id})`);
}

console.log(
  `\nSeeded 3 contracts, ${totalSrfs} SRFs, ${totalLines} invoice lines, ` +
    `${totalEntries} timesheet entries.\n` +
    `Every row carries the "${CTR_PREFIX}" CTR prefix; re-running removes them first.\n`,
);

process.exit(0);
