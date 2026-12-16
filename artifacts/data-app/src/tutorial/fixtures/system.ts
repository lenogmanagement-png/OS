/**
 * System: the company register and the activity log. All names are invented.
 */
import { nowIso, type Json, type Routes, type SandboxContext } from "../sandbox-kit";

const at = "2026-01-05T09:00:00.000Z";

export const TUTORIAL_COMPANIES: Json[] = [
  { id: 900301, name: "Demo Holdings Sdn Bhd", code: "DEMOH", registrationNo: "200101000001 (000001-A)", active: 1, sortOrder: 0, createdAt: at, updatedAt: at },
  { id: 900302, name: "Demo Engineering Services Sdn Bhd", code: "DEMOE", registrationNo: "200501000002 (000002-B)", active: 1, sortOrder: 1, createdAt: at, updatedAt: at },
  { id: 900303, name: "Demo Old Trading Sdn Bhd", code: "DEMOT", registrationNo: null, active: 1, sortOrder: 2, createdAt: at, updatedAt: at },
];

function minutesAgo(n: number): string {
  return new Date(Date.now() - n * 60_000).toISOString();
}

/** A short history of changes to the dummy contracts, newest first. */
function activitySeed(): Json[] {
  const e = (id: number, minutes: number, entityType: string, entityId: number, entityLabel: string, action: string, summary: string) => ({
    id, entityType, entityId, entityLabel, action, summary, actor: "Demo Planner", createdAt: minutesAgo(minutes),
  });
  return [
    e(900408, 35, "srf", 900102, "CTR-DEMO-0001-M", "updated", "SRF SRF-DEMO-002 updated: quotation Q-DEMO-002 sent to the client"),
    e(900407, 180, "srf", 900103, "CTR-DEMO-0001-M", "created", "SRF CTR-DEMO-0001-M created — DEMO Valve servicing support"),
    e(900406, 60 * 26, "srf", 900104, "CTR-DEMO-0001-M", "updated", "SRF SRF-DEMO-004 cancelled by the client"),
    e(900405, 60 * 27, "srf", 900201, "CTR-DEMO-0002-S", "updated", "SRF SRF-DEMO-101 updated: PO PO-DEMO-101 received"),
    e(900404, 60 * 50, "srf", 900101, "CTR-DEMO-0001-M", "updated", "SRF SRF-DEMO-001 closed: payment received"),
    e(900403, 60 * 75, "contract", 900002, "CTR-DEMO-0002", "updated", "Contract CTR-DEMO-0002 updated: payment term 60 days"),
    e(900402, 60 * 98, "contract", 900002, "CTR-DEMO-0002", "created", "Contract CTR-DEMO-0002 created"),
    e(900401, 60 * 99, "contract", 900001, "CTR-DEMO-0001", "created", "Contract CTR-DEMO-0001 created"),
  ];
}

export function registerSystem(r: Routes, ctx: SandboxContext): void {
  r.collection("/api/companies", TUTORIAL_COMPANIES, {
    firstNewId: 990301,
    newestFirst: false,
    defaults: () => ({ registrationNo: null, active: 1, sortOrder: 0 }),
    list: (rows, req) =>
      (req.query.get("includeInactive") === "true" ? rows : rows.filter((c) => c.active === 1))
        .slice()
        .sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder) || String(a.name).localeCompare(String(b.name))),
    validate: (row, _req, companies) => {
      if (!String(row.name ?? "").trim()) return "Registered name is required.";
      const dupe = companies.rows.some(
        (c) => c !== row && String(c.name).trim().toLowerCase() === String(row.name).trim().toLowerCase(),
      );
      return dupe ? "A company with that name already exists." : null;
    },
  });

  const activity = activitySeed();
  r.get("/api/activity", (req) => activity.slice(0, Number(req.query.get("limit") ?? 150)));
  // The contract screens log here the way the real server's logActivity() does.
  ctx.logActivity = (entry: Json) => {
    activity.unshift({ id: 990400 + activity.length, actor: ctx.userName, createdAt: nowIso(), ...entry });
  };
}
