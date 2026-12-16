/**
 * The tutorial's fake server.
 *
 * While a lesson runs, every request the app makes to `/api/...` is answered
 * here, in the browser, from dummy data held in memory. Nothing reaches the
 * real API except the handful of read-only identity calls in PASSTHROUGH and
 * the learner's own tutorial progress. Writes change the in-memory copy only,
 * so the real screens behave as if the save worked, and the whole copy is
 * thrown away when the lesson ends.
 *
 * Three layers keep real records safe, and each one alone is enough:
 *   1. `fetch`, `XMLHttpRequest` and `sendBeacon` are replaced, so requests
 *      are answered locally instead of being sent.
 *   2. The `odos_tutorial` cookie is set for the whole lesson. Cookies ride on
 *      every request the browser makes, however a screen makes it.
 *   3. The server refuses any write that carries that cookie
 *      (api-server `middlewares/tutorial.ts`).
 * Realtime record locks are switched off too (`lib/realtime.ts`), so opening a
 * dummy record never touches the lock on a real one.
 */
import { TUTORIAL_CONTRACTS } from "./fixtures/contracts";
import { TUTORIAL_NOTIFICATIONS, TUTORIAL_WORKSPACE_TASKS } from "./fixtures/misc";
import { isJobCompleted, isAwaitingSc, isPaymentReceived } from "@/lib/srf-stages";
import type { SandboxRequest } from "./types";
import { Routes, type SandboxContext, type SandboxResponse } from "./sandbox-kit";
import { registerModuleFixtures } from "./fixtures";

export const TUTORIAL_COOKIE = "odos_tutorial";

/** Read-only calls that still go to the real server, so the signed-in identity stays real. */
const PASSTHROUGH: { method: string; path: RegExp }[] = [
  { method: "GET", path: /^\/api\/auth\/me$/ },
  { method: "GET", path: /^\/api\/auth\/sso\/config$/ },
  { method: "POST", path: /^\/api\/auth\/logout$/ },
  { method: "GET", path: /^\/api\/tutorial\// },
  { method: "POST", path: /^\/api\/tutorial\// },
];

type Json = Record<string, unknown>;
type Row = Json & { id: number; parentContractId: number | null };

export type { SandboxResponse };

export interface SandboxHooks {
  /** Return a refusal to make the fake server answer with that error instead. */
  before?: (req: SandboxRequest) => SandboxResponse | null;
  after?: (req: SandboxRequest, res: SandboxResponse) => void;
}

/** What the sandbox saw. Read by the automated lesson test through `window`. */
export interface SandboxLog {
  handled: string[];
  unknown: string[];
  blocked: string[];
}

// Defaults a freshly created contract row carries (captured from a real
// POST /api/contracts response). Every other column starts null.
const NEW_ROW_DEFAULTS: Json = {
  quotationNo: "",
  quotationStatus: "Draft",
  quotationReviewStatus: "Pending",
  quotationSubmissionStatus: "Pending",
  quotationRevision: 0,
  invoiceStatus: "Draft",
  invoiceRevision: 0,
  invoiceRevisionHistory: [],
  quotationShowNames: true,
  isAdditionalSrf: false,
  sorType: "Fixed SoR",
  miscCost: 0.1,
  mcsApproved: false,
  invoiceApproved: false,
  mcsHasOt: false,
  docTimesheet: false,
  docAttendance: false,
  docOtForm: false,
  subSrfForm: false,
  subCwc: false,
  subMcs: false,
  subInvoice: false,
  subSupportingDocs: false,
  subOtForm: false,
  subTransmittal: false,
  cancelled: false,
};

// Server-owned on the real API: stripped from writes there, so here too.
const SERVER_OWNED = ["id", "createdAt", "updatedAt", "expectedPayment", "mcsHasOt", "mcsClaimValue"];

const NUMERIC = [
  "quotationValue", "poValue", "initialPoValue", "actualPoAmount", "invoiceAmount",
  "cost", "acv", "paymentTermDays", "miscCost",
];

function num(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

class FakeServer {
  rows = new Map<number, Row>();
  nextId = 990001;
  user: Json;
  /** Every other module's screens, registered from `fixtures/`. */
  routes = new Routes();
  ctx: SandboxContext;

  constructor(user: Json) {
    this.user = user;
    const userName = [user.firstName, user.lastName].filter(Boolean).join(" ") || String(user.email ?? "You");
    this.ctx = { user, userName };
    registerModuleFixtures(this.routes, this.ctx);
    for (const r of TUTORIAL_CONTRACTS) {
      const row = structuredClone(r) as Row;
      this.rows.set(row.id, row);
    }
  }

  private children(parentId: number): Row[] {
    return [...this.rows.values()]
      .filter((r) => r.parentContractId === parentId)
      .sort((a, b) => a.id - b.id);
  }

  private withChildFields(r: Row): Json {
    return {
      ...r,
      approvedInvoiceAmount: r.invoiceApproved ? num(r.invoiceAmount) : 0,
    };
  }

  // Simplified copy of the rollup GET /api/contracts adds to each master.
  private withRollups(master: Row): Json {
    const kids = this.children(master.id).filter((c) => !c.cancelled);
    let poValue = 0, invoiceAmount = 0, approvedInvoiceAmount = 0, paidAmount = 0;
    let closed = 0, ongoing = 0, paid = 0, yetToStart = 0, pendingToClose = 0, pendingToSc = 0;
    const t = today();
    for (const c of kids) {
      poValue += num(c.poValue);
      invoiceAmount += num(c.invoiceAmount);
      if (c.invoiceApproved) approvedInvoiceAmount += num(c.invoiceAmount);
      const isClosed = c.srfSubmission === "Complete";
      const start = (c.dateStart as string | null) ?? null;
      const end = (c.dateEnd as string | null) ?? null;
      if (isClosed) closed++;
      if (!isClosed && start && end && start <= t && t <= end) ongoing++;
      if (!isClosed && !isJobCompleted(c as never) && (!start || start > t)) yetToStart++;
      if (isPaymentReceived(c as never)) {
        paid++;
        paidAmount += num(c.invoiceAmount);
      }
      if (!isClosed && isJobCompleted(c as never)) pendingToClose++;
      if (isAwaitingSc(c as never)) pendingToSc++;
    }
    return {
      ...master,
      poValue,
      invoiceAmount,
      approvedInvoiceAmount,
      paidAmount,
      allSrfsClosed: kids.length > 0 && closed === kids.length,
      srfReceived: kids.length,
      srfClosed: closed,
      srfPaid: paid,
      srfYetToStart: yetToStart,
      srfOngoing: ongoing,
      srfPendingToClose: pendingToClose,
      srfPendingToSc: pendingToSc,
    };
  }

  private clean(body: Json | null): Json {
    const out: Json = { ...(body ?? {}) };
    for (const k of SERVER_OWNED) delete out[k];
    for (const k of NUMERIC) {
      if (out[k] === "" || out[k] === undefined) continue;
      if (out[k] !== null) out[k] = num(out[k]);
    }
    return out;
  }

  private create(body: Json | null): SandboxResponse {
    const blank: Json = {};
    for (const k of Object.keys(TUTORIAL_CONTRACTS[0])) blank[k] = null;
    const now = new Date().toISOString();
    const row = {
      ...blank,
      ...NEW_ROW_DEFAULTS,
      ...this.clean(body),
      id: this.nextId++,
      createdAt: now,
      updatedAt: now,
      parentContractId: (body?.parentContractId as number | null) ?? null,
    } as Row;
    this.rows.set(row.id, row);
    this.log(row, "created");
    return { status: 201, body: row };
  }

  /** The SRFs behind a dashboard KPI card (simplified from SRF_BUCKETS in routes/dashboard.ts). */
  private bucket(key: string): Json {
    const t = today();
    const rules: Record<string, [string, (r: Row) => boolean]> = {
      srfReceived: ["SRF Received", () => true],
      poReceived: ["PO Received", (r) => !!r.poNo || num(r.poValue) > 0],
      onGoingJob: ["On-Going Job", (r) => !isJobCompleted(r as never) && !!r.dateStart && String(r.dateStart) <= t],
      completedJob: ["Completed Job", (r) => isJobCompleted(r as never)],
      pendingToSc: ["Pending to SC", (r) => isAwaitingSc(r as never)],
      pendingPayment: ["Pending Payment", (r) => !!r.scSubmissionDate && !["Sent for Payment", "Received Payment"].includes(String(r.paymentStatus))],
      sentForPayment: ["Sent for Payment", (r) => r.paymentStatus === "Sent for Payment"],
      paid: ["Paid", (r) => isPaymentReceived(r as never)],
    };
    const [label, test] = rules[key] ?? rules.srfReceived;
    const rows = [...this.rows.values()]
      .filter((r) => r.parentContractId !== null && !r.cancelled && test(r))
      .map((r) => {
        const parent = this.rows.get(r.parentContractId as number);
        return { ...r, parentCtrNumber: parent?.ctrNumber ?? null, parentContractName: parent?.description ?? null };
      });
    return { bucket: key, label, count: rows.length, rows };
  }

  /** Same wording as the real server's logActivity() in routes/contracts.ts. */
  private log(row: Row, action: "created" | "updated"): void {
    const isSrf = row.parentContractId !== null;
    const label = String(row.ctrNumber ?? row.quotationNo ?? `#${row.id}`);
    const kind = isSrf ? "SRF" : "Contract";
    this.ctx.logActivity?.({
      entityType: isSrf ? "srf" : "contract",
      entityId: row.id,
      entityLabel: label,
      action,
      summary:
        action === "created" && row.description
          ? `${kind} ${label} created — ${row.description}`
          : `${kind} ${label} ${action}`,
    });
  }

  private search(q: string): Json {
    const needle = q.trim().toLowerCase();
    const match = (r: Row) =>
      ["ctrNumber", "srfReference", "description", "quotationNo", "client"].some((k) =>
        String(r[k] ?? "").toLowerCase().includes(needle),
      );
    const all = needle ? [...this.rows.values()].filter(match) : [];
    const hit = (r: Row, kind: "contract" | "srf") => ({
      kind,
      id: r.id,
      label: (kind === "contract" ? r.ctrNumber : r.srfReference) ?? `#${r.id}`,
      description: r.description ?? null,
      badge: null,
    });
    const groups = [
      { key: "contract", label: "Contracts", hits: all.filter((r) => !r.parentContractId).map((r) => hit(r, "contract")) },
      { key: "srf", label: "SRF Records", hits: all.filter((r) => r.parentContractId).map((r) => hit(r, "srf")) },
    ].filter((g) => g.hits.length > 0);
    return { groups };
  }

  handle(req: SandboxRequest): SandboxResponse | null {
    return this.routes.handle(req) ?? this.handleContracts(req);
  }

  private handleContracts(req: SandboxRequest): SandboxResponse | null {
    const { method, path } = req;
    let m: RegExpMatchArray | null;
    if (method === "GET") {
      if (path === "/api/contracts") {
        const search = (req.query.get("search") ?? "").toLowerCase();
        const masters = [...this.rows.values()]
          .filter((r) => r.parentContractId === null)
          .filter((r) => !search || JSON.stringify(r).toLowerCase().includes(search))
          .sort((a, b) => String(b.ctrNumber ?? "").localeCompare(String(a.ctrNumber ?? "")));
        return { status: 200, body: masters.map((r) => this.withRollups(r)) };
      }
      if (path === "/api/contracts/srfs") {
        const srfs = [...this.rows.values()].filter((r) => r.parentContractId !== null);
        return { status: 200, body: srfs.map((r) => this.withChildFields(r)) };
      }
      if ((m = path.match(/^\/api\/contracts\/(\d+)$/))) {
        const row = this.rows.get(Number(m[1]));
        return row ? { status: 200, body: row } : { status: 404, body: { error: "Contract not found" } };
      }
      if ((m = path.match(/^\/api\/contracts\/(\d+)\/children$/))) {
        return { status: 200, body: this.children(Number(m[1])).map((r) => this.withChildFields(r)) };
      }
      if (/^\/api\/contracts\/\d+\/(manpower|sor|proposals|attachments)$/.test(path)) {
        return { status: 200, body: [] };
      }
      if ((m = path.match(/^\/api\/contracts\/(\d+)\/documents\/(claim|quotation|invoice)$/))) {
        const row = this.rows.get(Number(m[1]));
        if (!row) return { status: 404, body: { error: "Contract not found" } };
        const kind = m[2];
        const revision = kind === "quotation" ? row.quotationRevision : kind === "invoice" ? row.invoiceRevision : 0;
        const status =
          kind === "claim" ? row.claimStatus : kind === "quotation" ? row.quotationSubmissionStatus : row.invoiceStatus;
        return {
          status: 200,
          body: {
            kind,
            label: kind[0].toUpperCase() + kind.slice(1),
            // Approved documents are locked until someone revises them.
            locked: kind === "claim" ? row.claimStatus === "Approved" : kind === "invoice" ? row.invoiceStatus === "Approved" : false,
            revision: revision ?? 0,
            status: status ?? null,
            revisions: [],
          },
        };
      }
      if ((m = path.match(/^\/api\/contracts\/(\d+)\/invoice-stage$/))) {
        const row = this.rows.get(Number(m[1]));
        if (!row) return { status: 404, body: { error: "Contract not found" } };
        return {
          status: 200,
          body: {
            invoiceStatus: row.invoiceStatus ?? "Draft",
            invoiceRevision: row.invoiceRevision ?? 0,
            importedAt: row.invoiceImportedAt ?? null,
            jobCompletion: { label: "Job Completion Claim", approved: row.claimStatus === "Approved" || row.mcsApproved === true },
          },
        };
      }
      if (path === "/api/dashboard/commercial-summary/srfs") return { status: 200, body: this.bucket(req.query.get("bucket") ?? "srfReceived") };
      if (path === "/api/mcs") return { status: 200, body: [] };
      if (path === "/api/search") return { status: 200, body: this.search(req.query.get("q") ?? "") };
      if (path === "/api/workspace/tasks") return { status: 200, body: structuredClone(TUTORIAL_WORKSPACE_TASKS) };
      if (path === "/api/notifications") return { status: 200, body: structuredClone(TUTORIAL_NOTIFICATIONS) };
      if (path === "/api/account/profile") return { status: 200, body: this.profile() };
      return null;
    }
    if (method === "POST" && path === "/api/contracts") return this.create(req.body);
    if (method === "PATCH" && (m = path.match(/^\/api\/contracts\/(\d+)$/))) {
      const row = this.rows.get(Number(m[1]));
      if (!row) return { status: 404, body: { error: "Contract not found" } };
      Object.assign(row, this.clean(req.body), { updatedAt: new Date().toISOString() });
      // Server-derived: Expected Payment = Sent for Payment date + the master's payment term.
      const parent = row.parentContractId ? this.rows.get(row.parentContractId) : null;
      if (parent && row.erpDate && parent.paymentTermDays != null) {
        const d = new Date(`${String(row.erpDate).slice(0, 10)}T00:00:00Z`);
        d.setUTCDate(d.getUTCDate() + num(parent.paymentTermDays));
        row.expectedPayment = d.toISOString().slice(0, 10);
      }
      this.log(row, "updated");
      return { status: 200, body: row };
    }
    if (method === "DELETE" && (m = path.match(/^\/api\/contracts\/(\d+)$/))) {
      const id = Number(m[1]);
      for (const c of this.children(id)) this.rows.delete(c.id);
      this.rows.delete(id);
      return { status: 204, body: null };
    }
    return null;
  }

  private profile(): Json {
    const u = this.user;
    return {
      id: u.id,
      firstName: u.firstName,
      lastName: u.lastName,
      email: u.email,
      alternativeEmail: null,
      phone: u.phone ?? "",
      position: u.position ?? null,
      companyType: u.companyType,
      companyName: u.companyName ?? null,
      department: u.department ?? null,
      subDepartment: u.subDepartment ?? null,
      role: u.role,
      status: u.status,
      reportingManager: null,
      moduleAccess: u.moduleAccess,
      moduleViewOnly: [],
      effectiveModules: u.moduleAccess,
      signature: null,
      createdAt: u.createdAt,
      createdBy: null,
      updatedAt: u.updatedAt,
      updatedBy: null,
    };
  }
}

// ─── Installing over the browser's own network calls ────────────────────────

let server: FakeServer | null = null;
let hooks: SandboxHooks = {};
let originalFetch: typeof window.fetch | null = null;
let originalXhrOpen: typeof XMLHttpRequest.prototype.open | null = null;
let originalXhrSend: typeof XMLHttpRequest.prototype.send | null = null;
let originalBeacon: typeof navigator.sendBeacon | null = null;
export const sandboxLog: SandboxLog = { handled: [], unknown: [], blocked: [] };

export function isSandboxInstalled(): boolean {
  return server !== null;
}

function isApi(url: URL): boolean {
  return url.origin === window.location.origin && url.pathname.startsWith("/api/");
}

function parseBody(raw: unknown): Json | null {
  if (raw == null) return null;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? (parsed as Json) : { value: parsed };
    } catch {
      return { raw };
    }
  }
  // File uploads and other non-JSON bodies: record that something was sent,
  // never what (the dummy server does not keep files).
  return { nonJsonBody: true };
}

function jsonResponse(res: SandboxResponse): Response {
  if (res.status === 204) return new Response(null, { status: 204 });
  return new Response(JSON.stringify(res.body), {
    status: res.status,
    headers: { "Content-Type": "application/json" },
  });
}

async function answer(method: string, url: URL, rawBody: unknown): Promise<Response> {
  const req: SandboxRequest = {
    method,
    path: url.pathname.replace(/\/+$/, ""),
    query: url.searchParams,
    body: parseBody(rawBody),
  };
  const label = `${method} ${req.path}`;
  // A short pause so loading states show, as they do against the real API.
  await new Promise((r) => setTimeout(r, 120));
  const refusal = hooks.before?.(req) ?? null;
  if (refusal) {
    sandboxLog.blocked.push(label);
    return jsonResponse(refusal);
  }
  const handled = server?.handle(req) ?? null;
  const res: SandboxResponse =
    handled ??
    (method === "GET"
      ? { status: 404, body: { error: "This screen does not have tutorial data yet." } }
      : {
          status: 403,
          body: { error: "Tutorial mode: this action is not part of the lesson, so nothing happened." },
        });
  (handled ? sandboxLog.handled : sandboxLog.unknown).push(label);
  hooks.after?.(req, res);
  return jsonResponse(res);
}

export function installSandbox(user: Json, nextHooks: SandboxHooks): void {
  server = new FakeServer(user);
  hooks = nextHooks;
  sandboxLog.handled = [];
  sandboxLog.unknown = [];
  sandboxLog.blocked = [];
  (window as unknown as { __odosTutorialSandbox?: SandboxLog }).__odosTutorialSandbox = sandboxLog;
  if (originalFetch) return;

  originalFetch = window.fetch;
  const passthroughFetch = originalFetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = input instanceof Request ? input : null;
    const url = new URL(request ? request.url : String(input), window.location.href);
    if (!server || !isApi(url)) return passthroughFetch(input, init);
    const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
    const path = url.pathname.replace(/\/+$/, "");
    if (PASSTHROUGH.some((p) => p.method === method && p.path.test(path))) {
      return passthroughFetch(input, init);
    }
    const body = init?.body ?? (request && method !== "GET" ? await request.clone().text() : null);
    return answer(method, url, body);
  };

  // Nothing in ODOS uses XHR or beacons for /api today. If a screen ever
  // does, the request fails here instead of reaching the real server.
  originalXhrOpen = XMLHttpRequest.prototype.open;
  originalXhrSend = XMLHttpRequest.prototype.send;
  const open = originalXhrOpen;
  const send = originalXhrSend;
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
    (this as unknown as { __tutorialUrl?: URL }).__tutorialUrl = new URL(String(url), window.location.href);
    return (open as (...a: unknown[]) => void).call(this, method, url, ...rest);
  } as typeof XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
    const url = (this as unknown as { __tutorialUrl?: URL }).__tutorialUrl;
    if (server && url && isApi(url)) {
      sandboxLog.blocked.push(`XHR ${url.pathname}`);
      setTimeout(() => this.dispatchEvent(new ProgressEvent("error")), 0);
      return;
    }
    return send.call(this, body);
  };
  if (navigator.sendBeacon) {
    originalBeacon = navigator.sendBeacon.bind(navigator);
    const beacon = originalBeacon;
    navigator.sendBeacon = (url: string | URL, data?: BodyInit | null) => {
      if (server && isApi(new URL(String(url), window.location.href))) {
        sandboxLog.blocked.push(`beacon ${String(url)}`);
        return false;
      }
      return beacon(url, data);
    };
  }
}

export function uninstallSandbox(): void {
  server = null;
  hooks = {};
  if (originalFetch) window.fetch = originalFetch;
  if (originalXhrOpen) XMLHttpRequest.prototype.open = originalXhrOpen;
  if (originalXhrSend) XMLHttpRequest.prototype.send = originalXhrSend;
  if (originalBeacon) navigator.sendBeacon = originalBeacon;
  originalFetch = null;
  originalXhrOpen = null;
  originalXhrSend = null;
  originalBeacon = null;
}

// ─── The cookie the server checks ───────────────────────────────────────────

export function setTutorialCookie(): void {
  document.cookie = `${TUTORIAL_COOKIE}=1; path=/; SameSite=Lax`;
}

export function clearTutorialCookie(): void {
  document.cookie = `${TUTORIAL_COOKIE}=; path=/; SameSite=Lax; max-age=0`;
}
