/**
 * Contract Management screens other than the contract record itself:
 * dashboard, weekly progress, alignment meeting, contacts, quotations and the
 * timesheet page. All people, companies and numbers are invented.
 */
import { created, notFound, nowIso, ok, todayIso, type Json, type Routes } from "../sandbox-kit";
import {
  COMMERCIAL_SUMMARY,
  DASHBOARD_CONTRACTS,
  HOLIDAYS,
  NEXT_MONTH_PO,
  PENDING_PO,
  S_CURVE,
} from "./cm-captured";
import { DEMO_MANPOWER, DEMO_PLANNER, DEMO_SOR } from "./workspace-captured";

const at = "2026-11-02T02:00:00.000Z";

const CONTACTS: Json[] = [
  { id: 900501, fullName: "Demo Aziz Rahman", position: "Contract Engineer", phoneNumber: "+60 12-000 0001", email: "aziz@client.example.invalid", department: "Contract", section: "Mechanical", claimResponsibility: "Invoice submission", createdAt: at, updatedAt: at },
  { id: 900502, fullName: "Demo Mei Ling Tan", position: "Plant Planner", phoneNumber: "+60 12-000 0002", email: "meiling@client.example.invalid", department: "Planning", section: "Electrical", claimResponsibility: "Job completion sign off", createdAt: at, updatedAt: at },
  { id: 900503, fullName: "Demo Rajesh Kumar", position: "Procurement Executive", phoneNumber: "+60 12-000 0003", email: "rajesh@client.example.invalid", department: "Procurement", section: null, claimResponsibility: "Purchase orders", createdAt: at, updatedAt: at },
];

const ALIGNMENT_ITEMS: Json[] = [
  { id: 900603, actionItem: "DEMO Follow up PO for SRF-DEMO-002", description: "Client to issue the PO before month end.", status: "Open", dueDate: "2026-12-20", assignedPersonnel: "Demo Aziz Rahman", isParkingLot: false, transferredAt: null, revision: 1, closedAt: null, createdAt: at, updatedAt: at },
  { id: 900602, actionItem: "DEMO Confirm shutdown manpower for January", description: "Six fitters and two riggers.", status: "On Hold", dueDate: "2027-01-05", assignedPersonnel: "Demo Mei Ling Tan", isParkingLot: false, transferredAt: null, revision: 1, closedAt: null, createdAt: at, updatedAt: at },
  { id: 900601, actionItem: "DEMO Submit SC for SRF-DEMO-001", description: "Service confirmation submitted and acknowledged.", status: "Closed", dueDate: "2026-03-30", assignedPersonnel: "Demo Planner", isParkingLot: false, transferredAt: null, revision: 2, closedAt: "2026-03-28T03:00:00.000Z", createdAt: at, updatedAt: at },
  { id: 900604, actionItem: "DEMO Discuss rate review for 2027", description: "Raise at the next meeting.", status: "Open", dueDate: null, assignedPersonnel: null, isParkingLot: true, transferredAt: null, revision: 1, closedAt: null, createdAt: at, updatedAt: at },
];

/**
 * Two numbers already taken this year (the series restarts each January), so
 * the learner always draws number 003 whatever year the lesson runs in.
 */
function runningNumbers(): Json[] {
  const yy = String(new Date().getFullYear()).slice(-2);
  const year = new Date().getFullYear();
  return [
    { id: 900702, runningNumber: 2, yearMonth: `${yy}01`, srfReference: "SRF-DEMO-002", quotationNo: `QT-MP-${yy}01_002`, createdAt: `${year}-01-20T01:00:00.000Z` },
    { id: 900701, runningNumber: 1, yearMonth: `${yy}01`, srfReference: "SRF-DEMO-001", quotationNo: `QT-MP-${yy}01_001`, createdAt: `${year}-01-06T01:00:00.000Z` },
  ];
}

const INITIAL_QUOTATIONS: Json[] = [
  { id: 900801, referenceContractId: null, mode: "free_text", quotationNo: "Q-DEMO-002", quotationDate: "2026-11-03", clientName: "Demo Petrochemical Sdn Bhd", clientAddress: "Lot 1, Demo Industrial Park, 26080 Kuantan", attentionTo: "Demo Aziz Rahman", subject: "DEMO Heat exchanger cleaning crew", yourRef: null, fromRef: "Demo Planner", srfNo: "SRF-DEMO-002", status: "final", createdAt: at, updatedAt: at },
];

const LINE_ITEMS: Json[] = [
  { id: 900901, initialQuotationId: 900801, description: "Mechanical fitter, day shift", referenceCode: "M-01", qty: "6.00", uom: "Man-day", unitPrice: "350.00", sourceSorId: null, sourceRateVariant: null, sortOrder: 0, createdAt: at, updatedAt: at },
  { id: 900902, initialQuotationId: 900801, description: "Rigger, day shift", referenceCode: "M-04", qty: "2.00", uom: "Man-day", unitPrice: "300.00", sourceSorId: null, sourceRateVariant: null, sortOrder: 1, createdAt: at, updatedAt: at },
];

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Weekly Contract Progress for whichever week is asked for. */
function weeklyProgress(weekStart: string): Json {
  const rows = [
    { contractId: 900001, ctrNumber: "CTR-DEMO-0001", description: "DEMO Plant maintenance manpower supply", plant: "P1", client: "Demo Petrochemical Sdn Bhd", closureCount: 2, closureAmount: 31800, scCount: 1, scAmount: 12400, paidCount: 1, paidAmount: 9600 },
    { contractId: 900002, ctrNumber: "CTR-DEMO-0002", description: "DEMO Scaffolding support services", plant: "P2", client: "Demo Fertiliser Sdn Bhd", closureCount: 1, closureAmount: 8200, scCount: 1, scAmount: 8200, paidCount: 0, paidAmount: 0 },
  ];
  const sum = (k: keyof (typeof rows)[number]) => rows.reduce((a, r) => a + Number(r[k]), 0);
  const daily = Array.from({ length: 7 }, (_, i) => ({
    date: addDays(weekStart, i),
    closed: [0, 1, 0, 1, 1, 0, 0][i],
    sc: [0, 0, 1, 0, 1, 0, 0][i],
    paid: [0, 0, 0, 1, 0, 0, 0][i],
  }));
  // Six months of cumulative amounts ending this week.
  const end = addDays(weekStart, 6);
  const series: Json[] = [];
  let closure = 0, sc = 0, paid = 0;
  for (let i = 179; i >= 0; i--) {
    const date = addDays(end, -i);
    if (i % 9 === 0) closure += 6400;
    if (i % 12 === 0) sc += 6100;
    if (i % 15 === 0) paid += 5900;
    series.push({ date, month: date.slice(0, 7), closureAmount: closure, scAmount: sc, paidAmount: paid });
  }
  return {
    weekStart,
    weekEnd: end,
    cumulative: { series, totalMonths: 6 },
    rows,
    daily,
    totals: {
      closureCount: sum("closureCount"),
      closureAmount: sum("closureAmount"),
      scCount: sum("scCount"),
      scAmount: sum("scAmount"),
      paidCount: sum("paidCount"),
      paidAmount: sum("paidAmount"),
    },
  };
}

function yymm(): string {
  const now = new Date();
  return `${String(now.getFullYear()).slice(-2)}${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function registerContractManagement(r: Routes): void {
  // Dashboard and Performance: read only.
  r.json("/api/dashboard/contracts", DASHBOARD_CONTRACTS);
  r.json("/api/dashboard/commercial-summary", COMMERCIAL_SUMMARY);
  r.json("/api/dashboard/s-curve", S_CURVE);
  r.json("/api/dashboard/pending-sc", []);

  // Weekly Contract Progress Update.
  r.get("/api/contracts/weekly-progress", (req) => weeklyProgress(req.query.get("weekStart") ?? todayIso()));
  r.json("/api/contracts/weekly-progress/pending-po", PENDING_PO);
  r.get("/api/contracts/weekly-progress/next-month-po", (req) => ({
    ...(NEXT_MONTH_PO as Json),
    ...(req.query.get("month") ? { month: req.query.get("month") } : {}),
  }));

  // Contact Depository.
  r.collection("/api/contacts", CONTACTS, {
    firstNewId: 990501,
    newestFirst: false,
    validate: (row) => (String(row.fullName ?? "").trim() ? null : "Full name is required."),
  });

  // Alignment Meeting Minute: action items and the parking lot.
  const base = "/api/contracts/alignment-meeting-items";
  const items = r.collection(base, ALIGNMENT_ITEMS, {
    firstNewId: 990601,
    without: ["update", "get"],
    defaults: () => ({ isParkingLot: false, transferredAt: null, revision: 1, closedAt: null, description: null, dueDate: null, assignedPersonnel: null }),
    derive: (row) => ({ closedAt: ["Closed", "Cancelled"].includes(String(row.status)) ? (row.closedAt ?? nowIso()) : null }),
    validate: (row) => (String(row.actionItem ?? "").trim() ? null : "Action item is required."),
  });
  r.add("POST", `${base}/parking-lot`, (req) => {
    const row = items.create({ ...(req.body ?? {}), isParkingLot: true, status: "Open" });
    return created(row);
  });
  r.add("POST", `${base}/parking-lot/transfer`, () => {
    const moved = items.rows.filter((i) => i.isParkingLot);
    for (const i of moved) Object.assign(i, { isParkingLot: false, status: "Open", closedAt: null, transferredAt: nowIso(), revision: Number(i.revision) + 1 });
    return ok({ count: moved.length, items: moved });
  });
  for (const path of [`${base}/parking-lot/:id`, `${base}/:id`]) {
    r.add("PATCH", path, (req, m) => {
      const row = items.find(m[1]);
      if (!row) return notFound("Action item");
      const { revision: _rev, ...values } = req.body ?? {};
      items.update(row, values);
      row.revision = Number(row.revision) + 1;
      return ok(row);
    });
  }

  // Quotation Running Number.
  const numbers = r.collection("/api/quotation-running-numbers", runningNumbers(), { firstNewId: 990701, without: ["update", "get"] });
  r.add("POST", "/api/quotation-running-numbers/generate", (req) => {
    const srfReference = String(req.body?.srfReference ?? "").trim();
    if (!srfReference) return { status: 400, body: { error: "srfReference is required" } };
    const yearMonth = yymm();
    const sameYear = numbers.rows.filter((n) => String(n.yearMonth).startsWith(yearMonth.slice(0, 2)));
    const runningNumber = sameYear.length ? Math.max(...sameYear.map((n) => Number(n.runningNumber))) + 1 : 1;
    const row = numbers.create({
      runningNumber,
      yearMonth,
      srfReference,
      quotationNo: `QT-MP-${yearMonth}_${String(runningNumber).padStart(3, "0")}`,
    });
    delete (row as Json).updatedAt;
    return created(row);
  });

  // Initial Quotation and its line items.
  const lines = r.collection("/api/initial-quotations/line-items", LINE_ITEMS, {
    firstNewId: 990901,
    newestFirst: false,
    without: ["list", "get", "create"],
    view: (row) => ({ ...row, qty: Number(row.qty ?? 0).toFixed(2), unitPrice: Number(row.unitPrice ?? 0).toFixed(2) }),
  });
  const quotes = r.collection("/api/initial-quotations", INITIAL_QUOTATIONS, {
    firstNewId: 990801,
    defaults: () => ({ quotationNo: null, quotationDate: null, clientName: null, clientAddress: null, attentionTo: null, subject: null, yourRef: null, fromRef: null, srfNo: null, status: "draft", referenceContractId: null }),
    view: (row) => row,
    without: ["get"],
  });
  r.add("GET", "/api/initial-quotations/:id", (_req, m) => {
    const row = quotes.find(m[1]);
    if (!row) return notFound("Quotation");
    return ok({ ...row, lineItems: lines.rows.filter((l) => String(l.initialQuotationId) === m[1]).map((l) => lines.view(l)) });
  });
  r.add("POST", "/api/initial-quotations/:id/line-items", (req, m) => {
    if (!quotes.find(m[1])) return notFound("Quotation");
    const row = lines.create({ ...(req.body ?? {}), initialQuotationId: Number(m[1]) });
    return created(lines.view(row));
  });
  r.json("/api/initial-quotations/sor-options/:contractId", []);

  // Contract workspace tabs. Only CTR-DEMO-0001 has workers and rates; the
  // rest fall through to the empty lists in sandbox.ts.
  r.json("/api/contracts/900001/manpower", DEMO_MANPOWER);
  r.json("/api/contracts/900001/sor", DEMO_SOR);
  r.get("/api/contracts/:id/manpower-planner", (_req, m) => structuredClone(DEMO_PLANNER.filter((p) => String(p.contractId) === m[1])));
  r.json("/api/contracts/:id/manpower/discarded", { batches: [], discardedAt: null, count: 0, totalDiscarded: 0 });
  r.json("/api/contracts/:id/manpower-utilisation", { months: [], workers: [] });
  r.json("/api/contracts/:id/overtime-hours", []);
  r.json("/api/contracts/:id/manhours", []);

  // Support Services SRFs (Stage 4 claim, payroll and profitability panels).
  const zeroCost = { checked: false, price: null, manpower: [] };
  r.get("/api/contracts/:id/support-services-cost-plan", (_req, m) => ({
    contractId: Number(m[1]),
    revision: 0,
    categories: { operation: zeroCost, ppe: zeroCost, plantEntry: zeroCost, male: zeroCost, female: zeroCost, miscellaneous: zeroCost },
  }));
  r.json("/api/contracts/:id/support-services-sor", []);
  r.json("/api/contracts/:id/support-services-claim", { lines: [], total: 0 });
  r.json("/api/contracts/:id/support-services-payroll", {
    rows: [],
    totals: { totSal: 0, additionsTotal: 0, deductionsTotal: 0, empEpf: 0, empSocso: 0, empEis: 0, pcb: 0, cp38: 0, zakat: 0, nettWages: 0, emplyrEpf: 0, emplyrSocso: 0, emplyrEis: 0, hrdf: 0, totalCost: 0 },
  });
  r.json("/api/contracts/:id/support-services-profitability", {
    managementFee: 0, assignedCost: 0, basicSalary: 0, statutoryContribution: 0, overtimeCost: 0, totalCost: 0, profit: 0, margin: null, feeSource: "quotation", invoiceBreakdown: null,
  });

  // Timesheet & MCS page.
  r.json("/api/timesheets/holidays", HOLIDAYS);
}
