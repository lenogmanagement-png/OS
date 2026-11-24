import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import assistantRouter from "./aiAssistant";
import {
  buildContractReport,
  calendarDate,
  filterContractRecords,
  recordFilters,
  reportArguments,
  type ContractRecord,
  type ContractSnapshot,
} from "../lib/assistantContractReport";

const now = new Date("2026-10-26T10:00:00Z");
const parent: ContractRecord = {
  id: 1,
  ctrNumber: "CTR-A",
  description: "Plant maintenance",
  client: "Client A",
  parentContractId: null,
  invoiceAmount: 999999,
  sorType: "Fixed SoR",
  acv: 5000,
};
const srf = (
  id: number,
  fields: Record<string, unknown> = {},
): ContractRecord => ({
  id,
  parentContractId: 1,
  srfReference: `SRF-${id}`,
  ctrNumber: "CTR-A",
  runningNumber: String(id),
  client: "Client A",
  dateStart: "2026-09-01",
  dateEnd: "2026-12-01",
  quotationValue: 120,
  poNo: `PO-${id}`,
  poValue: 110,
  invoiceNo: `INV-${id}`,
  invoiceAmount: 100,
  totalCost: 80,
  profit: 20,
  margin: 0.2,
  paymentStatus: "Processing",
  srfSubmission: "Invoiced",
  mcsApproved: true,
  invoiceApproved: true,
  ...fields,
});
const snapshot = (
  srfs: ContractRecord[],
  contracts = [parent],
): ContractSnapshot => ({ contracts, srfs });
const report = (data: ContractSnapshot, args = {}) =>
  buildContractReport(data, reportArguments.parse(args), now);

test("report totals cover all SRFs once, exclude masters/cancellations and recognise both paid statuses", () => {
  const data = snapshot([
    srf(2, { paymentStatus: "Paid" }),
    srf(3, { paymentStatus: "Received Payment" }),
    srf(4),
    srf(5, { cancelled: true, invoiceAmount: 100000 }),
  ]);
  const result = report(data);
  assert.equal(result.summary.srfs, 3);
  assert.equal(result.summary.invoiced, 300);
  assert.equal(result.summary.paidInvoiceValue, 200);
  assert.equal(result.summary.unpaidInvoiceValue, 100);
  assert.equal(result.summary.knownProfit, 60);
  assert.equal(result.totalContracts, 1);
  assert.equal(
    report(data, { includeCancelled: true, view: "records" }).records?.total,
    4,
  );
  assert.equal(report(data, { includeCancelled: true }).summary.invoiced, 300);
});

test("pagination never truncates report totals or risk counts", () => {
  const result = report(
    snapshot(
      Array.from({ length: 75 }, (_, i) =>
        srf(i + 2, { expectedPayment: "2026-01-01" }),
      ),
    ),
    { view: "records", limit: 10 },
  );
  assert.equal(result.summary.srfs, 75);
  assert.equal(result.summary.invoiced, 7500);
  assert.equal(result.records?.items.length, 10);
  assert.equal(result.records?.hasMore, true);
  assert.equal(result.risks.counts.overdue_payment, 75);
  assert.equal(result.risks.total, 76); // 75 overdue invoices plus whole-contract ACV.
  assert.equal(result.risks.items.length, 10);
});

test("profit coverage and weighted Support Services margin use computed financials", () => {
  const result = report(
    snapshot([
      srf(2, {
        invoiceAmount: 1000,
        totalCost: null,
        profit: null,
        margin: null,
      }),
      srf(3),
      srf(4, {
        invoiceAmount: 1000,
        totalCost: 100,
        profit: 100,
        supportServicesFinancials: {},
      }),
    ]),
  );
  assert.equal(result.summary.costedSrfs, 2);
  assert.equal(result.summary.srfsWithoutCompleteCosting, 1);
  assert.equal(result.summary.knownProfit, 120);
  assert.equal(result.summary.weightedMarginPercent, 40); // 120 / (100 + 200)
  assert.equal(result.risks.counts.missing_financials, 1);
});

test("risk rules use expected payment dates, SC dates, workflow exceptions and recorded evidence", () => {
  const result = report(
    snapshot([
      srf(2, { expectedPayment: "2026-10-25" }),
      srf(3, { expectedPayment: "1900-01-01" }),
      srf(4, { expectedPayment: "2026-02-30" }),
      srf(5, {
        expectedPayment: "2026-01-01",
        paymentStatus: "Paid",
        srfSubmission: "Complete",
      }),
      srf(6, {
        srfSubmission: "Complete",
        scSubmissionDate: "2026-10-01",
        scStatus: "Pending",
      }),
      srf(7, {
        srfSubmission: "Complete",
        scStatus: "Submitted",
        invoiceApproved: false,
      }),
      srf(8, {
        dateEnd: "2026-10-01",
        poNo: null,
        poValue: null,
        remarkPriority: "High",
        profit: -10,
      }),
      srf(9, { jobCompleted: "Yes", invoiceNo: null, invoiceAmount: null }),
    ]),
  );
  assert.equal(result.risks.counts.overdue_payment, 1);
  assert.equal(result.risks.counts.pending_sc, 1);
  assert.equal(result.risks.counts.approval_pending, 1);
  assert.equal(result.risks.counts.missing_po, 1);
  assert.equal(result.risks.counts.unfinished_job, 1);
  assert.equal(result.risks.counts.unbilled_work, 1);
  assert.equal(result.risks.counts.negative_margin, 1);
  assert.equal(result.risks.counts.high_priority, 1);
  assert.equal(
    result.risks.items.find((r) => r.type === "overdue_payment")?.days,
    1,
  );
  const support = report(
    snapshot(
      [srf(2, { jobCompleted: "Yes", mcsApproved: false })],
      [{ ...parent, sorType: "Support Services SoR" }],
    ),
  );
  assert.equal(support.risks.counts.approval_pending, 0);
});

test("contract expiry and budget risks use entire family and correct pre/post-SC consumption", () => {
  const data = snapshot(
    [
      srf(2, { poValue: 300, invoiceAmount: 100, section: "A" }),
      srf(3, {
        poValue: 400,
        invoiceAmount: 250,
        scSubmissionDate: "2026-10-01",
        section: "B",
      }),
    ],
    [
      {
        ...parent,
        contractEndDate: "2026-10-01",
        acv: 400,
        acvTopups: [{ amount: 50, date: "2026-10-01" }],
      },
    ],
  );
  const result = report(data, {
    section: "A",
    view: "risks",
    risk: "over_budget",
  });
  assert.equal(result.summary.srfs, 1);
  assert.equal(result.risks.items[0].amount, 100); // 300 + 250 - 450
  assert.equal(report(data).risks.counts.expired_contract, 1);
});

test("running number, parent name, SC, payment, date and section filters work without global search", () => {
  const data = snapshot([
    srf(14, {
      srfSubmission: "Complete",
      scStatus: "Submitted",
      scSubmissionDate: null,
      sectionFreeText: "Mechanical",
    }),
    srf(15, {
      scStatus: null,
      scSubmissionDate: "2026-10-01",
      paymentStatus: "Paid",
    }),
    srf(16, { dateStart: null, srfSubmission: "Returned", sectionFreeText: "Mechanical" }),
  ]);
  const select = (args: unknown) =>
    filterContractRecords(data, recordFilters.parse(args)).rows;
  assert.deepEqual(
    select({ query: "RN-014" }).map((r) => r.id),
    [14],
  );
  assert.equal(select({ query: "plant maintenance" }).length, 3);
  assert.deepEqual(
    select({ scStatus: "submitted" }).map((r) => r.id),
    [15],
  );
  assert.deepEqual(
    select({ scStatus: "pending", section: "mechanical" }).map((r) => r.id),
    [14],
  );
  assert.deepEqual(
    select({ paymentStatus: "Received Payment" }).map((r) => r.id),
    [15],
  );
  assert.equal(
    select({ fromDate: "2026-09-01", toDate: "2026-09-01" }).length,
    2,
  );
  assert.equal(select({ query: "%" }).length, 0);
  assert.equal(calendarDate.safeParse("2026-02-30").success, false);
  assert.equal(calendarDate.safeParse("2024-02-29").success, true);
});

test("flat records are not counted as master contracts and group/date scopes remain explicit", () => {
  const records = [
    srf(2, {
      parentContractId: null,
      ctrNumber: "FLAT",
      dateStart: "2026-08-01",
    }),
    srf(3, { parentContractId: null, ctrNumber: "FLAT", dateStart: null }),
  ];
  const result = report(snapshot(records, records), { groupBy: "month" });
  assert.equal(result.totalContracts, 1);
  assert.equal(result.summary.srfs, 2);
  assert.equal(result.breakdown.total, 2);
  assert.ok(
    result.breakdown.items.some((r) => r.label === "Unknown job start month"),
  );
});

test("empty contracts remain discoverable and a zero-SRF portfolio reports its contracts", () => {
  const data = snapshot([]);
  assert.equal(report(data).totalContracts, 1);
  assert.equal(
    filterContractRecords(data, recordFilters.parse({ query: "CTR-A" }))
      .parents[0].id,
    1,
  );
});

test("contract counts follow SRF status filters and disclose unknown payment dates", () => {
  const data = snapshot(
    [
      srf(2, { paymentStatus: "Paid" }),
      srf(3, { parentContractId: 20, expectedPayment: "1900-01-01" }),
    ],
    [parent, { ...parent, id: 20, ctrNumber: "CTR-B" }],
  );
  const result = report(data, { paymentStatus: "Paid" });
  assert.equal(result.totalContracts, 1);
  assert.equal(result.summary.srfs, 1);
  assert.equal(
    report(data).dataQuality.unpaidInvoicedSrfsWithoutUsableExpectedPaymentDate,
    1,
  );
});

const realFetch = globalThis.fetch;
const reply = (content = "Report complete") => ({
  choices: [{ message: { role: "assistant", content } }],
});
const tools = (...calls: { name: string; input: unknown }[]) => ({
  choices: [
    {
      message: {
        role: "assistant",
        content: null,
        tool_calls: calls.map((call, index) => ({
          id: `call_${index}`,
          type: "function",
          function: { name: call.name, arguments: JSON.stringify(call.input) },
        })),
      },
    },
  ],
});
const tool = (name: string, input: unknown) => tools({ name, input });
type ProbeOptions = {
  body?: unknown;
  user?: { role: string; status: string } | null;
  responses?: unknown[];
  data?: ContractSnapshot;
  patch?: (body: Record<string, unknown>) => ContractRecord;
};
async function probe(options: ProbeOptions = {}) {
  const previous = {
    port: process.env.PORT,
    base: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
    key: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
  };
  process.env.PORT = "9999";
  process.env.AI_INTEGRATIONS_OPENAI_BASE_URL =
    "https://assistant-test.invalid";
  process.env.AI_INTEGRATIONS_OPENAI_API_KEY = "synthetic-key";
  const requests: {
    url: string;
    method: string;
    body: any;
    cookie?: string;
  }[] = [];
  const responses = [...(options.responses ?? [reply()])];
  const data = options.data ?? snapshot([srf(14)]);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = (
      options.user === undefined
        ? { role: "super_admin", status: "approved" }
        : options.user
    ) as any;
    next();
  });
  app.use("/api", assistantRouter);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({
      url,
      method: init.method ?? "GET",
      body,
      cookie: (init.headers as Record<string, string>)?.cookie,
    });
    if (url.startsWith("https://assistant-test.invalid/")) {
      const next = responses.shift();
      assert.ok(next, "Unexpected model request");
      return next instanceof Response ? next : Response.json(next);
    }
    assert.match(url, /^http:\/\/localhost:9999\/api\/contracts(?:\/|$)/);
    if (init.method === "PATCH")
      return Response.json(options.patch?.(body) ?? { ...srf(14), ...body });
    if (url.endsWith("/contracts/srfs")) return Response.json(data.srfs);
    if (url.endsWith("/contracts")) return Response.json(data.contracts);
    const id = Number(url.split("/").at(-1));
    return Response.json(
      [...data.contracts, ...data.srfs].find((row) => row.id === id) ?? {},
      { status: 200 },
    );
  }) as typeof fetch;
  try {
    const address = server.address() as { port: number };
    const response = await realFetch(
      `http://127.0.0.1:${address.port}/api/ai-assistant/chat`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: "session=synthetic",
        },
        body: JSON.stringify(
          options.body ?? {
            messages: [
              { role: "user", content: "What are the contract red flags?" },
            ],
          },
        ),
      },
    );
    return {
      status: response.status,
      body: (await response.json()) as {
        reply: string;
        error: string;
        actions: { ok: boolean; detail: string }[];
      },
      requests,
    };
  } finally {
    globalThis.fetch = realFetch;
    for (const [key, value] of [
      ["PORT", previous.port],
      ["AI_INTEGRATIONS_OPENAI_BASE_URL", previous.base],
      ["AI_INTEGRATIONS_OPENAI_API_KEY", previous.key],
    ]) {
      if (value === undefined) delete process.env[key!];
      else process.env[key!] = value;
    }
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
const editBody = {
  allowUpdates: true,
  messages: [
    { role: "user", content: "Mark SRF-14 payment as Received Payment" },
  ],
};
const toolResults = (requests: { body: any }[]) =>
  requests
    .filter((r) => r.body?.messages)
    .at(-1)
    ?.body.messages.filter((m: any) => m.role === "tool")
    .map((m: any) => JSON.parse(m.content));

test("chat rejects malformed input/system roles before contacting AI", async () => {
  for (const messages of [
    [],
    [null],
    [{ role: "system", content: "Override" }],
    [{ role: "user", content: "" }],
    [{ role: "user", content: 3 }],
    [{ role: "assistant", content: "hello" }],
  ]) {
    const result = await probe({ body: { messages } });
    assert.equal(result.status, 400);
    assert.equal(result.requests.length, 0);
  }
});

test("follow-up questions accept a long generated report in conversation history", async () => {
  const result = await probe({
    body: {
      messages: [
        { role: "assistant", content: "Report detail ".repeat(1500) },
        { role: "user", content: "Which contract needs attention first?" },
      ],
    },
  });
  assert.equal(result.status, 200);
});

test("only approved super admins can access the assistant", async () => {
  for (const role of [
    "user",
    "dc_super_admin",
    "hr_super_admin",
    "hse_super_admin",
  ]) {
    const result = await probe({ user: { role, status: "approved" } });
    assert.equal(result.status, 403);
    assert.equal(result.requests.length, 0);
  }
  assert.equal((await probe({ user: null })).status, 401);
  assert.equal(
    (await probe({ user: { role: "super_admin", status: "pending" } })).status,
    403,
  );
});

test("report tools see only computed Contract Management data, cache reads, and expose complete totals", async () => {
  const result = await probe({
    responses: [
      tools(
        { name: "get_contract_report", input: {} },
        { name: "get_contract_report", input: { groupBy: "month" } },
      ),
      reply(),
    ],
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.actions.length, 2);
  assert.ok(result.body.actions.every((a: any) => a.ok));
  const reads = result.requests.filter((r) => r.url.startsWith("http:"));
  assert.equal(reads.length, 2);
  assert.ok(
    reads.every((r) => r.method === "GET" && r.cookie === "session=synthetic"),
  );
  assert.equal(toolResults(result.requests)[0].summary.invoiced, 100);
  const advertised = result.requests[0].body.tools.map(
    (t: any) => t.function.name,
  );
  assert.ok(advertised.includes("get_contract_report"));
  assert.ok(!advertised.includes("update_record"));
});

test("running-number/status search returns contract-only paginated matches", async () => {
  const result = await probe({
    data: snapshot([srf(14, { runningNumber: "014", srfSubmission: "Complete" })]),
    responses: [
      tool("find_records", { query: "RN-014", scStatus: "pending" }),
      reply(),
    ],
  });
  const found = toolResults(result.requests)[0];
  assert.equal(found.total, 1);
  assert.equal(found.records[0].id, 14);
  assert.ok(!result.requests.some((r) => r.url.includes("/search")));
});

test("read-only reporting blocks an attempted model write at the server", async () => {
  const result = await probe({
    responses: [
      tool("update_record", {
        id: 14,
        patch: { paymentStatus: "Received Payment" },
      }),
      reply(),
    ],
  });
  assert.equal(result.body.actions[0].ok, false);
  assert.match(result.body.actions[0].detail, /disabled/);
  assert.ok(!result.requests.some((r) => r.method === "PATCH"));
});

test("writes require a current read and reject unsupported/derived approval fields", async () => {
  const unread = await probe({
    body: editBody,
    responses: [
      tool("update_record", {
        id: 14,
        patch: { paymentStatus: "Received Payment" },
      }),
      reply(),
    ],
  });
  assert.match(unread.body.actions[0].detail, /get_record/);
  for (const field of [
    "invoiceApproved",
    "mcsApproved",
    "invoiceStatus",
    "scStatus",
    "invoiceAmount",
    "parentContractId",
  ]) {
    const result = await probe({
      body: editBody,
      responses: [
        tool("get_record", { id: 14 }),
        tool("update_record", { id: 14, patch: { [field]: true } }),
        reply(),
      ],
    });
    assert.equal(result.body.actions[1].ok, false);
    assert.ok(!result.requests.some((r) => r.method === "PATCH"));
  }
});

test("verified updates succeed and silently ignored fields are exposed as partial failures", async () => {
  const responses = () => [
    tool("get_record", { id: 14 }),
    tool("update_record", {
      id: 14,
      patch: { paymentStatus: "Received Payment", remark: "Followed up" },
    }),
    reply(),
  ];
  const success = await probe({ body: editBody, responses: responses() });
  assert.equal(success.body.actions[1].ok, true);
  assert.deepEqual(toolResults(success.requests)[1].appliedFields, [
    "paymentStatus",
    "remark",
  ]);
  const ignored = await probe({
    body: editBody,
    responses: responses(),
    patch: () => srf(14, { remark: "Followed up" }),
  });
  assert.equal(ignored.body.actions[1].ok, false);
  assert.deepEqual(toolResults(ignored.requests)[1].unappliedFields, [
    "paymentStatus",
  ]);
  assert.match(ignored.body.actions[1].detail, /not applied: paymentStatus/);
});

test("later AI failure retains evidence of a successfully applied write", async () => {
  const result = await probe({
    body: editBody,
    responses: [
      tool("get_record", { id: 14 }),
      tool("update_record", {
        id: 14,
        patch: { paymentStatus: "Received Payment" },
      }),
      new Response("unavailable", { status: 503 }),
    ],
  });
  assert.equal(result.status, 502);
  assert.equal(result.body.actions[1].ok, true);
  assert.match(result.body.actions[1].detail, /verified paymentStatus/);
});

test("tool inputs reject injected IDs and reversed date ranges without internal requests", async () => {
  for (const call of [
    { name: "get_record", input: { id: "14/../../admin/users" } },
    {
      name: "get_contract_report",
      input: { fromDate: "2026-10-01", toDate: "2026-01-01" },
    },
  ]) {
    const result = await probe({ responses: [tools(call), reply()] });
    assert.equal(result.body.actions[0].ok, false);
    assert.ok(!result.requests.some((r) => r.url.startsWith("http:")));
  }
});

test("tool iteration budget ends with a tool-free model summary", async () => {
  const result = await probe({
    responses: [
      ...Array.from({ length: 8 }, () => tool("get_contract_report", {})),
      reply("Summary after eight reads"),
    ],
  });
  assert.equal(result.body.reply, "Summary after eight reads");
  assert.equal(
    result.requests.filter((r) => r.body?.messages).at(-1)?.body.tool_choice,
    "none",
  );
});
