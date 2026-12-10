/**
 * HR Contract Administration: the overall manpower database, potential
 * manpower, offer letters and the payroll summary. Every person is invented
 * and no NRIC is a real format number (all start 000000).
 */
import { notFound, nowIso, ok, type Json, type Routes, type SandboxContext } from "../sandbox-kit";

const at = "2026-01-05T09:00:00.000Z";

function inDays(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

const CTR1 = { contractId: 900001, contractFound: true, parentContractId: null, ctrNumber: "CTR-DEMO-0001", runningNumber: null, plant: "P1", subLocation: "Area 3", contractDescription: "DEMO Plant maintenance manpower supply", masterContractStartDate: "2026-01-01" };
const CTR2 = { contractId: 900002, contractFound: true, parentContractId: null, ctrNumber: "CTR-DEMO-0002", runningNumber: null, plant: "P2", subLocation: null, contractDescription: "DEMO Scaffolding support services", masterContractStartDate: "2026-03-01" };

/** Contract end dates are set relative to today so "Expiring Soon" always has someone in it. */
function manpowerDatabase(): Json[] {
  const w = (id: number, name: string, nric: string, age: number, position: string, attachedTo: string, salary: string, start: string, end: string, ctr: Json) => ({
    id, name, nric, age, position, attachedTo, reportingDepartment: attachedTo, salary,
    contractStartDate: start, contractEndDate: end, status: "Active", ...ctr,
    remark: null, remarkUpdatedBy: null, remarkUpdatedAt: null, hrms: null,
  });
  return [
    w(900951, "Demo Ahmad Firdaus", "000000-00-0001", 34, "Mechanical Fitter", "Mechanical", "3800.00", "2026-01-01", inDays(200), CTR1),
    w(900952, "Demo Lee Wei Jian", "000000-00-0002", 29, "Mechanical Fitter", "Mechanical", "3700.00", "2026-01-01", inDays(200), CTR1),
    w(900953, "Demo Suresh Pillai", "000000-00-0003", 41, "Rigger", "Mechanical", "3100.00", "2026-03-01", inDays(24), CTR1),
    w(900954, "Demo Nurul Izzah", "000000-00-0004", 31, "Electrician (Chargeman)", "Electrical", "4200.00", "2026-02-01", inDays(200), CTR1),
    w(900955, "Demo Kamal Ariffin", "000000-00-0005", 38, "Scaffolder", "Scaffolding", "2900.00", "2026-03-01", inDays(45), CTR2),
    w(900956, "Demo Jason Wong", "000000-00-0006", 27, "Scaffolding Supervisor", "Scaffolding", "4500.00", "2026-03-01", inDays(300), CTR2),
  ];
}

const POTENTIAL_CONTRACTS: Json[] = [
  { id: 900001, ctrNumber: "CTR-DEMO-0001", plant: "P1", subLocation: "Area 3", description: "DEMO Plant maintenance manpower supply", cancelled: false },
  { id: 900002, ctrNumber: "CTR-DEMO-0002", plant: "P2", subLocation: null, description: "DEMO Scaffolding support services", cancelled: false },
];

const STEPS_PENDING = {
  clientConfirmation: "Not Submitted",
  documentSubmission: "Pending",
  applicationForm: "Pending",
  offerLetter: "Pending",
  onboardStatus: "Pending",
  confirmation: "Pending",
};

function contractFields(contractId: unknown): Json {
  const c = POTENTIAL_CONTRACTS.find((x) => x.id === Number(contractId));
  return {
    contractCtrNumber: c?.ctrNumber ?? null,
    contractPlant: c?.plant ?? null,
    contractSubLocation: c?.subLocation ?? null,
    contractDescription: c?.description ?? null,
  };
}

const POTENTIAL: Json[] = [
  {
    id: 900981, name: "Demo Faizal Osman", nric: "000000-00-0011", phone: "+60 13-000 0011", position: "Mechanical Fitter",
    contractId: 900001, expectedStartDate: inDays(14), salary: "3600.00", pic: "Demo HR Officer",
    ...STEPS_PENDING, clientConfirmation: "Approved", documentSubmission: "Partially Submitted",
    remark: "Waiting for his medical report.", manpowerId: null, confirmedAt: null, confirmedByName: null,
    createdByName: "Demo HR Officer", createdAt: at, updatedAt: at, ...contractFields(900001),
  },
];

const OFFER_CONTRACTS: Json[] = [
  { id: 900001, ctrNumber: "CTR-DEMO-0001", plant: "P1", sorType: "Fixed SoR", cancelled: false },
  { id: 900002, ctrNumber: "CTR-DEMO-0002", plant: "P2", sorType: "Support Services SoR", cancelled: false },
];

function offer(id: number, letterType: string, refSeries: string, runningNumber: number, employeeName: string, position: string, monthlySalary: string, contractId: number | null, extra: Json = {}): Json {
  return {
    id, manualOurRef: null, letterType, refSeries, refYear: 2026, runningNumber, letterDate: "2026-02-20",
    employeeName, nric: `000000-00-00${String(id).slice(-2)}`, address: "No. 1, Jalan Demo, 26080 Kuantan, Pahang",
    position, monthlySalary, employmentStartDate: "2026-03-01", employmentEndDate: "2027-02-28",
    placeOfWork: contractId === 900002 ? "Demo Fertiliser Plant P2" : "Demo Petrochemical Plant P1",
    reportingTo: "Site Supervisor", effectiveDate: null, servicesProvided: null, ratePeriod: null, hourlyRate: null,
    contractId, ctrNumber: OFFER_CONTRACTS.find((c) => c.id === contractId)?.ctrNumber ?? null,
    createdAt: at, updatedAt: at, ...extra,
  };
}

const OFFER_LETTERS: Json[] = [
  offer(900991, "fixed_sor", "ECS", 1, "Demo Suresh Pillai", "Rigger", "3100.00", 900001),
  offer(900992, "fixed_sor", "ECS", 2, "Demo Nurul Izzah", "Electrician (Chargeman)", "4200.00", 900001),
  offer(900993, "support_service_sor", "SS", 1, "Demo Kamal Ariffin", "Scaffolder", "2900.00", 900002),
  offer(900994, "independent_contractor", "IC", 1, "Demo Rosli Hamid", "Rotating Equipment Specialist", "0.00", null, {
    effectiveDate: "2026-04-01", servicesProvided: "Pump and compressor alignment", ratePeriod: "shutdown", hourlyRate: "95.00",
  }),
];

/** Twelve month cards; months already past carry invented totals. */
function payrollMonths(year: number): Json {
  const now = new Date();
  const months = Array.from({ length: 12 }, (_, i) => {
    const past = year < now.getFullYear() || (year === now.getFullYear() && i < now.getMonth());
    const cost = past ? 26800 + i * 410 : 0;
    return {
      year, month: i + 1,
      filledCount: past ? 6 : 0, rosterCount: 6,
      totalCost: cost.toFixed(2), nettWages: (cost * 0.82).toFixed(2),
      updatedAt: past ? new Date(year, i + 1, 3).toISOString() : null,
    };
  });
  return { year, rosterCount: 6, months };
}

export function registerHr(r: Routes, ctx: SandboxContext): void {
  const database = manpowerDatabase();
  r.json("/api/hr/manpower-database", database);
  r.json("/api/hr/manpower-database/hrms-unplaced", []);
  r.add("PUT", "/api/hr/manpower-database/:id/remark", (req, m) => {
    const row = database.find((w) => String(w.id) === m[1]);
    if (!row) return notFound("Worker");
    const remark = String(req.body?.remark ?? "").trim();
    Object.assign(row, { remark: remark || null, remarkUpdatedBy: remark ? ctx.userName : null, remarkUpdatedAt: remark ? nowIso() : null });
    return ok({ remark: row.remark, remarkUpdatedBy: row.remarkUpdatedBy, remarkUpdatedAt: row.remarkUpdatedAt });
  });

  r.json("/api/hr/potential-manpower/contracts", POTENTIAL_CONTRACTS);
  r.collection("/api/hr/potential-manpower", POTENTIAL, {
    firstNewId: 990981,
    newestFirst: false,
    defaults: () => ({
      nric: null, phone: null, position: null, contractId: null, expectedStartDate: null, salary: null, pic: null,
      ...STEPS_PENDING, remark: null, manpowerId: null, confirmedAt: null, confirmedByName: null, createdByName: ctx.userName,
    }),
    derive: (row) => ({
      ...contractFields(row.contractId),
      salary: row.salary == null || row.salary === "" ? null : Number(String(row.salary).replace(/,/g, "")).toFixed(2),
    }),
    validate: (row) => {
      if (!String(row.name ?? "").trim()) return "Name is required";
      // Confirming is what onboards a worker onto the contract: not part of the tutorial.
      if (row.confirmation === "Confirmed") return "Tutorial mode: confirming would add the worker to the contract, so it is not done here.";
      return null;
    },
  });

  r.json("/api/hr/offer-letters/contracts", OFFER_CONTRACTS);
  r.collection("/api/hr/offer-letters", OFFER_LETTERS, { firstNewId: 990991, without: ["create", "update", "delete"] });

  r.get("/api/hr/payroll-summary/months", (req) => payrollMonths(Number(req.query.get("year") ?? new Date().getFullYear())));
}
