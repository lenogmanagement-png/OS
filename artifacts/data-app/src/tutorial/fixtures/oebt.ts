/**
 * OEBT: process improvement plans, CAPA reports, the workload tracker and
 * client feedback. All people and events are invented.
 */
import { created, notFound, nowIso, ok, todayIso, type Json, type Routes, type SandboxContext } from "../sandbox-kit";
import { WORKLOAD_ACTIVITIES, WORKLOAD_STAFF } from "./oebt-captured";

const at = "2026-09-01T02:00:00.000Z";

function progress(id: number, planId: number, progressDate: string, actualPercent: number, plannedPercent: number, note: string): Json {
  return { id, planId, progressDate, actualPercent, plannedPercent, note, recordedBy: "Demo Haziq", recordedById: null, createdAt: at };
}

const PLANS: Json[] = [
  {
    id: 900601, registeredBy: "Demo Haziq", registeredById: null, department: "Operation",
    processName: "SRF closure", specificProcess: "Service confirmation follow up",
    recommendation: "Send the SC pack to the client within 3 working days of invoice approval, with a weekly chaser list.",
    status: "In Progress", remark: null, startDate: "2026-09-01", targetDate: "2027-01-31",
    createdAt: at, updatedAt: at, images: [],
    progress: [progress(900611, 900601, "2026-10-01", 20, 25, "Chaser list drafted."), progress(900612, 900601, "2026-11-15", 45, 50, "Piloted on CTR-DEMO-0001.")],
    currentPercent: 45, lastUpdatedAt: "2026-11-15",
  },
  {
    id: 900602, registeredBy: "Demo Haziq", registeredById: null, department: "Operation",
    processName: "PPE issuance", specificProcess: "PPE stock count",
    recommendation: "Move the monthly PPE count to a shared checklist instead of paper.",
    status: "Completed", remark: "Checklist in use since October.", startDate: "2026-07-01", targetDate: "2026-10-31",
    createdAt: at, updatedAt: at, images: [],
    progress: [progress(900613, 900602, "2026-10-30", 100, 100, "Done.")],
    currentPercent: 100, lastUpdatedAt: "2026-10-30",
  },
];

const CAPA_BLANK: Json = {
  sourceOfProblem: null, reportDate: null, problemDescription: null, impactDepartment: null, errorDetectedBy: null,
  clientPicNames: null, dateOfOccurrence: null, problemIdentifiedBy: null, eventTitle: null, eventType: null,
  impactsForClient: null, impactsForLenog: null, teamTenureCapacity: null, executiveSummary: null, controlFailures: null,
  rootCause: null, correctiveActions: null, preventiveRequired: false, preventiveActions: null, closureRemarks: null,
  closureBullets: null, approvedByName: null, approvedByTitle: null, approvedDate: null, approverComments: null,
};

const CAPA: Json[] = [
  {
    ...CAPA_BLANK, id: 900621, capaNo: "001", runningNumber: 1, dateIssued: "2026-08-12", capaType: "Corrective",
    issuedBy: "Demo Haziq", issuedTo: "Demo Zarina", status: "Closed", dateClosed: "2026-09-20",
    nonconformityDescription: "DEMO Invoice sent to the client with the wrong PO number.",
    rootCause: "PO number typed by hand from an old email.",
    correctiveActions: [{ action: "Reissue the invoice with the correct PO.", byWhom: "Demo Zarina", byDate: "2026-08-15" }],
    closureRemarks: "Invoice reissued and accepted.", createdAt: at, updatedAt: at,
  },
  {
    ...CAPA_BLANK, id: 900622, capaNo: "002", runningNumber: 2, dateIssued: "2026-11-25", capaType: "Preventive",
    issuedBy: "Demo Haziq", issuedTo: "Demo Daniel", status: "Open", dateClosed: null,
    nonconformityDescription: "DEMO Timesheets for one crew reached the office a week late.",
    createdAt: at, updatedAt: at,
  },
];

const FEEDBACK: Json[] = [
  {
    id: 900631, serviceType: "manpower_supply", dateRecorded: "2026-11-05",
    feedback: "DEMO Client asked for earlier notice when a worker is replaced.",
    actionTaken: "Replacement notice added to the weekly update.", owner: "Demo Zarina", dueDate: "2026-11-30",
    status: "Closed", previousStatus: "In Progress", remark: null, npsScore: 8, keyThemes: ["Communication"],
    improvementTarget: null, targetDate: null, recordedBy: "Demo Haziq", recordedById: null, createdAt: at, updatedAt: at,
  },
  {
    id: 900632, serviceType: "manpower_supply", dateRecorded: "2026-12-01",
    feedback: "DEMO Night shift fitters arrived 30 minutes late twice this week.",
    actionTaken: null, owner: "Demo Daniel", dueDate: "2026-12-15",
    status: "Open", previousStatus: null, remark: null, npsScore: 6, keyThemes: ["Punctuality"],
    improvementTarget: null, targetDate: null, recordedBy: "Demo Haziq", recordedById: null, createdAt: at, updatedAt: at,
  },
  {
    id: 900633, serviceType: "other", dateRecorded: "2026-10-20",
    feedback: "DEMO Scaffolding inspection tags were missing on two bays.",
    actionTaken: "Tags replaced and checklist updated.", owner: "Demo Kamal", dueDate: "2026-10-25",
    status: "Closed", previousStatus: "Open", remark: null, npsScore: null, keyThemes: ["Safety"],
    improvementTarget: null, targetDate: null, recordedBy: "Demo Haziq", recordedById: null, createdAt: at, updatedAt: at,
  },
];

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function registerOebt(r: Routes, ctx: SandboxContext): void {
  // Process Improvement Action Plan.
  const plans = r.collection("/api/oebt/improvement-plans", PLANS, {
    firstNewId: 990601,
    defaults: () => ({ registeredBy: ctx.userName, registeredById: null, remark: null, progress: [], images: [], currentPercent: 0, lastUpdatedAt: null }),
    validate: (row) => {
      for (const k of ["department", "processName", "specificProcess", "recommendation", "startDate", "targetDate"])
        if (!String(row[k] ?? "").trim()) return "Fill in every required field.";
      return String(row.targetDate) < String(row.startDate) ? "Target date cannot be before the start date." : null;
    },
  });
  let progressId = 990611;
  r.add("POST", "/api/oebt/improvement-plans/:id/progress", (req, m) => {
    const plan = plans.find(m[1]);
    if (!plan) return notFound("Plan");
    const row = {
      id: progressId++, planId: plan.id, plannedPercent: 0, note: null, ...(req.body ?? {}),
      recordedBy: ctx.userName, recordedById: null, createdAt: nowIso(),
    } as Json;
    const history = [...(plan.progress as Json[]), row].sort((a, b) => String(a.progressDate).localeCompare(String(b.progressDate)));
    const latest = history[history.length - 1];
    Object.assign(plan, { progress: history, currentPercent: latest.actualPercent, lastUpdatedAt: latest.progressDate });
    return created(row);
  });

  // CAPA.
  r.collection("/api/oebt/capa", CAPA, {
    firstNewId: 990621,
    newestFirst: false,
    defaults: () => ({ ...CAPA_BLANK }),
    derive: (row, store) => {
      if (row.runningNumber) return {};
      const next = Math.max(0, ...store.rows.map((c) => Number(c.runningNumber ?? 0))) + 1;
      return { runningNumber: next, capaNo: String(next).padStart(3, "0") };
    },
  });

  // Client Feedback Action Tracker.
  r.collection("/api/oebt/client-feedback", FEEDBACK, {
    firstNewId: 990631,
    defaults: () => ({ previousStatus: null, recordedBy: ctx.userName, recordedById: null, keyThemes: null, npsScore: null }),
    list: (rows, req) => rows.filter((f) => !req.query.get("service") || f.serviceType === req.query.get("service")),
    validate: (row) => (String(row.feedback ?? "").trim() ? null : "Feedback is required."),
  });

  // Workload Tracker: the same activity list every day, with actual hours on past days.
  const saved = new Map<string, Json>();
  const rowsFor = (date: string): Json[] => {
    const past = date < todayIso();
    return Object.entries(WORKLOAD_ACTIVITIES).flatMap(([staffId, list]) =>
      list.map(([activityId, activity, frequency, referenceHours]) => {
        const key = `${date}|${activityId}`;
        const entry = saved.get(key);
        const daily = frequency === "Daily";
        return {
          activityId, staffId: Number(staffId), activity, frequency, referenceHours,
          estimatedHours: referenceHours,
          actualHours: past && daily ? referenceHours : null,
          remarks: null, revision: past && daily ? 1 : null, updatedAt: null, recordedBy: past && daily ? "Demo Haziq" : null,
          ...(entry ?? {}),
        };
      }),
    );
  };
  r.get("/api/oebt/workload", (req) => {
    const date = req.query.get("date") ?? todayIso();
    return { date, staff: structuredClone(WORKLOAD_STAFF), rows: rowsFor(date), calendarEvents: [] };
  });
  r.get("/api/oebt/workload/weekly", (req) => {
    const date = req.query.get("date") ?? todayIso();
    const d = new Date(`${date}T00:00:00Z`);
    const start = addDays(date, -((d.getUTCDay() + 6) % 7));
    const days = Array.from({ length: 7 }, (_, i) => {
      const day = addDays(start, i);
      return { date: day, staff: structuredClone(WORKLOAD_STAFF), rows: rowsFor(day), calendarEvents: [] };
    });
    return { start, end: addDays(start, 6), staff: structuredClone(WORKLOAD_STAFF), days };
  });
  r.get("/api/oebt/workload/calendar", () => ({ staff: structuredClone(WORKLOAD_STAFF), events: [] }));
  r.add("PUT", "/api/oebt/workload/entries", (req) => {
    const date = String(req.body?.date ?? "");
    const rows = (req.body?.rows as Json[] | undefined) ?? [];
    for (const row of rows) {
      const key = `${date}|${row.activityId}`;
      const prev = saved.get(key);
      saved.set(key, {
        estimatedHours: row.estimatedHours, actualHours: row.actualHours, remarks: row.remarks ?? null,
        revision: Number(prev?.revision ?? row.revision ?? 0) + 1, updatedAt: nowIso(), recordedBy: ctx.userName,
      });
    }
    return ok({ ok: true, saved: rows.length });
  });
}
