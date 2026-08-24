/**
 * OEBT — Process Improvement Action Plan and CAPA.
 *
 * Hand-written client, like every module added since the OpenAPI spec stopped
 * being the source of truth: a local `request<T>()`, `credentials: "include"`,
 * interfaces mirroring the server.
 */

export const IMPROVEMENT_STATUSES = [
  "Not Started",
  "In Progress",
  "Completed",
  "On Hold",
  "Cancelled",
] as const;
export type ImprovementStatus = (typeof IMPROVEMENT_STATUSES)[number];

export const CAPA_STATUSES = ["Open", "Closed"] as const;
export type CapaStatus = (typeof CAPA_STATUSES)[number];

export interface ImprovementProgress {
  id: number;
  planId: number;
  progressDate: string;
  actualPercent: number;
  plannedPercent: number;
  note: string | null;
  recordedBy: string;
  recordedById: number | null;
  createdAt: string;
}

export interface ImprovementImage {
  id: number;
  planId: number;
  filename: string;
  originalName: string;
  mimeType: string;
  fileSize: number;
  uploadedBy: string | null;
  createdAt: string;
}

export interface ImprovementPlan {
  id: number;
  registeredBy: string;
  registeredById: number | null;
  department: string;
  processName: string;
  specificProcess: string;
  recommendation: string;
  status: ImprovementStatus;
  remark: string | null;
  startDate: string;
  targetDate: string;
  createdAt: string;
  updatedAt: string;
  /** The full archive, oldest first. */
  progress: ImprovementProgress[];
  images: ImprovementImage[];
  /** Derived server-side from the newest progress row; never stored. */
  currentPercent: number;
  lastUpdatedAt: string | null;
}

export type InsertImprovementPlan = Pick<
  ImprovementPlan,
  | "department"
  | "processName"
  | "specificProcess"
  | "recommendation"
  | "status"
  | "remark"
  | "startDate"
  | "targetDate"
>;

export interface CapaReport {
  id: number;
  capaNo: string;
  runningNumber: number;
  dateIssued: string;
  capaType: string;
  issuedBy: string;
  issuedTo: string;
  nonconformityDescription: string;
  status: CapaStatus;
  dateClosed: string | null;

  sourceOfProblem: string | null;
  reportDate: string | null;
  problemDescription: string | null;
  impactDepartment: string | null;
  errorDetectedBy: string | null;
  clientPicNames: string | null;
  dateOfOccurrence: string | null;
  problemIdentifiedBy: string | null;
  eventTitle: string | null;
  eventType: string | null;
  impactsForClient: string | null;
  impactsForLenog: string | null;
  teamTenureCapacity: string | null;
  executiveSummary: string | null;
  controlFailures: string | null;
  rootCause: string | null;

  correctiveActions: CorrectiveAction[] | null;
  preventiveRequired: boolean;
  preventiveActions: PreventiveAction[] | null;

  closureRemarks: string | null;
  closureBullets: string | null;
  approvedByName: string | null;
  approvedByTitle: string | null;
  approvedDate: string | null;
  approverComments: string | null;

  createdAt: string;
  updatedAt: string;
}

export interface CorrectiveAction {
  action: string;
  byWhom: string;
  byDate: string;
}

export interface PreventiveAction {
  action: string;
  specific: string;
  measurable: string;
  achievable: string;
  relevant: string;
  timeBound: string;
  byWhom: string;
  byDate: string;
}

export type InsertCapaReport = Omit<
  CapaReport,
  "id" | "capaNo" | "runningNumber" | "createdAt" | "updatedAt"
>;

class OebtApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "content-type": "application/json" },
    ...init,
  });
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    throw new OebtApiError(
      res.status,
      body?.error || `Request failed (${res.status})`,
    );
  }
  return body as T;
}

// ── Process Improvement Action Plan ───────────────────────────────────────

export function listImprovementPlans() {
  return request<ImprovementPlan[]>("/api/oebt/improvement-plans");
}

export function createImprovementPlan(input: InsertImprovementPlan) {
  return request<ImprovementPlan>("/api/oebt/improvement-plans", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateImprovementPlan(
  id: number,
  input: Partial<InsertImprovementPlan>,
) {
  return request<ImprovementPlan>(`/api/oebt/improvement-plans/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteImprovementPlan(id: number) {
  return request<{ ok: true }>(`/api/oebt/improvement-plans/${id}`, {
    method: "DELETE",
  });
}

export function addImprovementProgress(
  planId: number,
  input: {
    progressDate: string;
    actualPercent: number;
    plannedPercent?: number;
    note?: string | null;
  },
) {
  return request<ImprovementProgress>(
    `/api/oebt/improvement-plans/${planId}/progress`,
    { method: "POST", body: JSON.stringify(input) },
  );
}

export function deleteImprovementProgress(planId: number, progressId: number) {
  return request<{ ok: true }>(
    `/api/oebt/improvement-plans/${planId}/progress/${progressId}`,
    { method: "DELETE" },
  );
}

/**
 * Multipart, so no JSON content-type here — the browser has to set its own
 * boundary. JPG and PNG only; the server rejects anything else.
 */
export async function uploadImprovementImages(planId: number, files: File[]) {
  const form = new FormData();
  for (const file of files) form.append("files", file);
  const res = await fetch(`/api/oebt/improvement-plans/${planId}/images`, {
    method: "POST",
    credentials: "include",
    body: form,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new OebtApiError(
      res.status,
      body?.error || `Upload failed (${res.status})`,
    );
  }
  return body as ImprovementImage[];
}

export function deleteImprovementImage(imageId: number) {
  return request<{ ok: true }>(`/api/oebt/improvement-images/${imageId}`, {
    method: "DELETE",
  });
}

export const improvementImageUrl = (imageId: number) =>
  `/api/oebt/improvement-images/${imageId}/file`;

// ── CAPA ──────────────────────────────────────────────────────────────────

export function listCapaReports() {
  return request<CapaReport[]>("/api/oebt/capa");
}

export function createCapaReport(input: InsertCapaReport) {
  return request<CapaReport>("/api/oebt/capa", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateCapaReport(id: number, input: Partial<InsertCapaReport>) {
  return request<CapaReport>(`/api/oebt/capa/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteCapaReport(id: number) {
  return request<{ ok: true }>(`/api/oebt/capa/${id}`, { method: "DELETE" });
}

// ── Shared derivations ────────────────────────────────────────────────────

/**
 * The planned percentage at a date: 0% before the plan starts, 100% from the
 * target on, linear in between. Mirrors `plannedPercentAt` in the Drizzle
 * schema — the server pre-fills a progress update with it, and the chart
 * draws the planned line from the same rule.
 */
export function plannedPercentAt(
  startDate: string,
  targetDate: string,
  onDate: string,
): number {
  const start = Date.parse(`${startDate}T00:00:00`);
  const target = Date.parse(`${targetDate}T00:00:00`);
  const on = Date.parse(`${onDate}T00:00:00`);
  if (!Number.isFinite(start) || !Number.isFinite(target) || !Number.isFinite(on)) {
    return 0;
  }
  if (on <= start) return 0;
  if (on >= target || target <= start) return 100;
  return Math.round(((on - start) / (target - start)) * 100);
}

export interface SCurvePoint {
  month: string;
  label: string;
  planned: number | null;
  actual: number | null;
}

/**
 * The S-curve series for a set of plans, by month.
 *
 * Each month takes the *last* update in that month — progress is cumulative,
 * so the newest figure is the position reached, never a sum. Months with no
 * update carry the previous month's actual forward, which is what makes the
 * line a curve rather than a dot plot; the planned line is interpolated from
 * the baseline and so is continuous by construction.
 *
 * Several plans average rather than add: a curve of "150%" because three
 * plans each reached 50% would be unreadable.
 */
export function sCurveSeries(plans: ImprovementPlan[]): SCurvePoint[] {
  if (plans.length === 0) return [];

  const monthOf = (iso: string) => iso.slice(0, 7);
  const months = new Set<string>();
  for (const plan of plans) {
    months.add(monthOf(plan.startDate));
    months.add(monthOf(plan.targetDate));
    for (const p of plan.progress) months.add(monthOf(p.progressDate));
  }
  if (months.size === 0) return [];

  // Fill the gaps between the first and last month so the axis is continuous.
  const sorted = [...months].sort();
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const axis: string[] = [];
  const cursor = new Date(`${first}-01T00:00:00`);
  const end = new Date(`${last}-01T00:00:00`);
  while (cursor <= end && axis.length < 240) {
    axis.push(
      `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}`,
    );
    cursor.setMonth(cursor.getMonth() + 1);
  }

  // The last day of a month, so "planned by end of March" is what is plotted.
  const monthEnd = (month: string) => {
    const d = new Date(`${month}-01T00:00:00`);
    d.setMonth(d.getMonth() + 1);
    d.setDate(0);
    return d.toISOString().slice(0, 10);
  };

  return axis.map((month) => {
    const asOf = monthEnd(month);
    const actuals: number[] = [];
    const planneds: number[] = [];

    for (const plan of plans) {
      if (monthOf(plan.startDate) > month) continue; // not started yet
      planneds.push(plannedPercentAt(plan.startDate, plan.targetDate, asOf));

      const upTo = plan.progress.filter((p) => p.progressDate <= asOf);
      // No update yet means 0% reported, not "no data" — a plan that has
      // started and reported nothing is behind, and the curve should say so.
      actuals.push(upTo.length ? upTo[upTo.length - 1]!.actualPercent : 0);
    }

    const mean = (xs: number[]) =>
      xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;

    const [y, m] = month.split("-");
    const label = new Date(`${month}-01T00:00:00`).toLocaleDateString("en-GB", {
      month: "short",
      year: "2-digit",
    });
    return {
      month,
      label: label || `${m}/${y}`,
      planned: mean(planneds),
      actual: mean(actuals),
    };
  });
}

export { OebtApiError };

// ── Client Feedback Action Tracker ────────────────────────────────────────

export const CLIENT_FEEDBACK_SERVICES = ["manpower_supply", "other"] as const;
export type ClientFeedbackService = (typeof CLIENT_FEEDBACK_SERVICES)[number];

export const CLIENT_FEEDBACK_SERVICE_LABELS: Record<
  ClientFeedbackService,
  string
> = {
  manpower_supply: "Manpower Supply Services",
  other: "Other Services",
};

/** The URL segment each service line lives at, and back again. */
export const CLIENT_FEEDBACK_SERVICE_SLUGS: Record<
  ClientFeedbackService,
  string
> = {
  manpower_supply: "manpower-supply",
  other: "other-services",
};

export function serviceFromSlug(
  slug: string | undefined,
): ClientFeedbackService | null {
  const hit = (
    Object.entries(CLIENT_FEEDBACK_SERVICE_SLUGS) as Array<
      [ClientFeedbackService, string]
    >
  ).find(([, s]) => s === slug);
  return hit ? hit[0] : null;
}

export const CLIENT_FEEDBACK_STATUSES = [
  "Open",
  "In Progress",
  "Pending Client",
  "Closed",
  "Cancelled",
] as const;
export type ClientFeedbackStatus = (typeof CLIENT_FEEDBACK_STATUSES)[number];

export interface ClientFeedback {
  id: number;
  serviceType: ClientFeedbackService;
  dateRecorded: string;
  feedback: string;
  actionTaken: string | null;
  owner: string | null;
  dueDate: string | null;
  status: ClientFeedbackStatus;
  /** Server-maintained: what the status was before the current one. */
  previousStatus: ClientFeedbackStatus | null;
  remark: string | null;
  /** The client's 0–10 recommend score, or null if they gave none. */
  npsScore: number | null;
  keyThemes: string[] | null;
  improvementTarget: string | null;
  targetDate: string | null;
  recordedBy: string | null;
  recordedById: number | null;
  createdAt: string;
  updatedAt: string;
}

export type InsertClientFeedback = Omit<
  ClientFeedback,
  | "id"
  | "previousStatus"
  | "recordedBy"
  | "recordedById"
  | "createdAt"
  | "updatedAt"
>;

export function listClientFeedback(service?: ClientFeedbackService) {
  const qs = service ? `?service=${service}` : "";
  return request<ClientFeedback[]>(`/api/oebt/client-feedback${qs}`);
}

export function createClientFeedback(input: InsertClientFeedback) {
  return request<ClientFeedback>("/api/oebt/client-feedback", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateClientFeedback(
  id: number,
  input: Partial<InsertClientFeedback>,
) {
  return request<ClientFeedback>(`/api/oebt/client-feedback/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteClientFeedback(id: number) {
  return request<{ ok: true }>(`/api/oebt/client-feedback/${id}`, {
    method: "DELETE",
  });
}

/**
 * Overdue is a function of today, never a stored flag — mirrors
 * `isClientFeedbackOverdue` in the Drizzle schema so the card count and the
 * row tint cannot disagree.
 */
export function isClientFeedbackOverdue(
  row: { dueDate: string | null; status: string },
  today: string,
): boolean {
  if (!row.dueDate) return false;
  if (row.status === "Closed" || row.status === "Cancelled") return false;
  return row.dueDate < today;
}

export function npsBandFor(
  score: number | null | undefined,
): "promoter" | "passive" | "detractor" | null {
  if (score == null) return null;
  if (score >= 9) return "promoter";
  if (score >= 7) return "passive";
  return "detractor";
}

export interface NpsSummary {
  responses: number;
  promoters: number;
  passives: number;
  detractors: number;
  score: number | null;
  average: number | null;
}

/**
 * Net Promoter Score: %promoters − %detractors over the rows that carried a
 * score. Rows with no score are excluded rather than counted as neutral — an
 * unanswered survey is not a passive response. Mirrors `npsSummaryFor` in the
 * schema.
 */
export function npsSummaryFor(
  rows: Array<{ npsScore: number | null }>,
): NpsSummary {
  let promoters = 0;
  let passives = 0;
  let detractors = 0;
  let total = 0;
  for (const row of rows) {
    const band = npsBandFor(row.npsScore);
    if (!band) continue;
    total += row.npsScore as number;
    if (band === "promoter") promoters++;
    else if (band === "passive") passives++;
    else detractors++;
  }
  const responses = promoters + passives + detractors;
  return {
    responses,
    promoters,
    passives,
    detractors,
    score: responses
      ? Math.round(((promoters - detractors) / responses) * 100)
      : null,
    average: responses ? Math.round((total / responses) * 10) / 10 : null,
  };
}

/**
 * How often each theme appears, most frequent first. A record naming three
 * themes counts once against each, so the totals are expected to exceed the
 * row count.
 */
export function keyThemeCounts(
  rows: Array<{ keyThemes: string[] | null }>,
): Array<{ theme: string; count: number }> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    for (const theme of row.keyThemes ?? []) {
      const name = theme.trim();
      if (!name) continue;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([theme, count]) => ({ theme, count }))
    .sort((a, b) => b.count - a.count || a.theme.localeCompare(b.theme));
}
