import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import type { AddressInfo } from "node:net";
import forms from "./facilityForms";
import bookings from "./facilityBookings";
import { requireAuth } from "../middlewares/auth";
import { insertFacilityFormTemplateSchema } from "@workspace/db";
import {
  visibleFormFields,
  visibleFormValues,
  validateFormValues,
  formDefinitionErrors,
  type FormFieldDef,
} from "../../../../lib/db/src/facility-form-rules";
const legacy: FormFieldDef[] = [
  { key: "original_key", label: "Original", type: "text", required: true },
  { key: "consent", label: "Consent", type: "checkbox", required: true },
];
const field = (
  key: string,
  overrides: Partial<FormFieldDef> = {},
): FormFieldDef => ({
  key,
  label: key,
  type: "text",
  required: false,
  validation: {},
  ...overrides,
});
const fields = [
  field("kind", { type: "radio", options: ["Other", "Standard"] }),
  field("detail", {
    required: true,
    validation: { minLength: 3, maxLength: 10 },
    showWhen: { fieldKey: "kind", operator: "equals", value: "Other" },
  }),
  field("extra", { showWhen: { fieldKey: "detail", operator: "not_empty" } }),
];
const template = {
  id: 71,
  name: "Existing template",
  status: "Published",
  category: "transport",
  fields: legacy,
  createdById: 11,
};
const user = {
  id: 11,
  firstName: "Fixture",
  lastName: "Employee",
  email: "test@example.invalid",
  role: "user",
  status: "approved",
  moduleAccess: ["facility_management"],
  moduleViewOnly: [],
};
function fakeDb(rows: unknown[][] = []) {
  const writes: any[] = [];
  const makeQuery = (result: unknown[]) => {
    const q: any = {
      then: (ok: any, fail: any) => Promise.resolve(result).then(ok, fail),
    };
    for (const name of ["from", "where", "orderBy", "limit", "for"]) q[name] = () => q;
    return q;
  };
  const fake: any = {
    execute: async () => ({ rows: [{ ready: false }] }),
    transaction: async (fn: any) => fn(fake),
    select: () => makeQuery(rows.shift() ?? []),
    insert: () => ({
      values: (data: any) => {
        writes.push(data);
        return { returning: async () => [{ id: 91, ...data }] };
      },
    }),
    update: () => ({
      set: (data: any) => {
        writes.push(data);
        return {
          where: () => ({ returning: async () => [{ ...template, ...data }] }),
        };
      },
    }),
    delete: () => {
      throw new Error("Unexpected delete");
    },
  };
  (globalThis as any).__opsTestDb = fake;
  return writes;
}
async function request(
  path: string,
  method = "GET",
  body?: unknown,
  identity: any = user,
) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = identity;
    next();
  });
  app.use("/api", requireAuth, forms, bookings);
  app.use((err: Error, _req: any, res: any, _next: any) =>
    res.status(500).json({ error: err.message }),
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  try {
    const response = await fetch(
      `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/facility/${path}`,
      {
        method,
        headers: { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
    );
    return { status: response.status, body: (await response.json()) as any };
  } finally {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  }
}
test("legacy field keys, schema, false checkbox answers and presence-only semantics remain compatible", () => {
  assert.equal(
    insertFacilityFormTemplateSchema.safeParse({ ...template, fields: legacy })
      .success,
    true,
  );
  assert.deepEqual(
    validateFormValues(legacy, { original_key: "old answer", consent: false }),
    {},
  );
  assert.equal(
    validateFormValues(legacy, {}).original_key,
    "This question is required.",
  );
  assert.deepEqual(
    validateFormValues(
      [field("oldEmail", { type: "email", validation: undefined })],
      { oldEmail: "legacy free text" },
    ),
    {},
  );
});
test("conditions hide required questions and descendants, strip hidden answers, and accept false comparisons", () => {
  assert.deepEqual(
    visibleFormFields(fields, { kind: "Standard", detail: "stale" }).map(
      (f) => f.key,
    ),
    ["kind"],
  );
  assert.deepEqual(validateFormValues(fields, { kind: "Standard" }), {});
  assert.ok(validateFormValues(fields, { kind: "Other" }).detail);
  assert.ok(validateFormValues(fields, { kind: "Other", detail: "ab" }).detail);
  assert.deepEqual(
    validateFormValues(fields, { kind: "Other", detail: "valid" }),
    {},
  );
  assert.deepEqual(
    visibleFormValues(fields, {
      kind: "Standard",
      detail: "stale",
      extra: "stale",
    }),
    { kind: "Standard" },
  );
  const check = [
    field("checked", { type: "checkbox" }),
    field("reason", {
      showWhen: { fieldKey: "checked", operator: "equals", value: false },
    }),
  ];
  assert.equal(visibleFormFields(check, { checked: false }).length, 2);
});
test("server rules reject invalid numbers, dates, formats, choice values and duplicates", () => {
  const cases: [FormFieldDef, unknown][] = [
    [field("n", { type: "number", validation: { min: 2, max: 5 } }), "1"],
    [field("n", { type: "number" }), "Infinity"],
    [field("d", { type: "date" }), "2026-02-30"],
    [field("e", { type: "email" }), "invalid"],
    [field("t", { type: "time" }), "25:00"],
    [field("c", { type: "checkbox" }), "false"],
    [field("s", { type: "select", options: ["A"] }), "B"],
    [field("m", { type: "multiselect", options: ["A"] }), ["A", "A"]],
    [field("m", { type: "multiselect", options: ["A"] }), ["B"]],
  ];
  for (const [f, value] of cases)
    assert.ok(validateFormValues([f], { [f.key]: value })[f.key], f.type);
  assert.deepEqual(
    validateFormValues(
      [field("m", { type: "multiselect", required: true, options: ["A"] })],
      { m: ["A"] },
    ),
    {},
  );
  assert.ok(
    validateFormValues(
      [field("m", { type: "multiselect", required: true, options: ["A"] })],
      { m: [] },
    ).m,
  );
});
test("definition validation rejects cycles, forward references, missing options and inverted limits", () => {
  assert.deepEqual(formDefinitionErrors(fields), {});
  for (const f of [
    field("a", { showWhen: { fieldKey: "a", operator: "not_empty" } }),
    field("a", { type: "radio", options: [] }),
    field("a", { validation: { min: 5, max: 2 } }),
    field("a", { validation: { minLength: -1 } }),
  ]) {
    assert.ok(formDefinitionErrors([f]).a);
    assert.equal(
      insertFacilityFormTemplateSchema.safeParse({ ...template, fields: [f] })
        .success,
      false,
    );
  }
  assert.ok(formDefinitionErrors([fields[1], fields[0]]).detail);
});
test("existing template directory and historical snapshots are returned without writes", async () => {
  const snapshot = [{ ...legacy[0], label: "Historical label" }];
  const submission = {
    id: 9,
    templateId: 71,
    fieldSnapshot: snapshot,
    values: { original_key: "Historical answer" },
  };
  const before = JSON.stringify(submission);
  const writes = fakeDb([
    [template],
    [{ id: 9, templateId: 71 }],
    [submission],
  ]);
  const list = await request("form-templates");
  assert.equal(list.status, 200);
  assert.equal(list.body[0].id, 71);
  assert.equal(list.body[0].submissionCount, 1);
  const old = await request("form-submissions?templateId=71");
  assert.equal(old.body[0].fieldSnapshot[0].label, "Historical label");
  assert.equal(JSON.stringify(submission), before);
  assert.equal(writes.length, 0);
});
test("enhanced submission validates on server, stamps session identity and keeps complete field snapshot", async () => {
  const writes = fakeDb([[{ ...template, fields }], [{ ...template, fields }]]);
  const bad = await request("form-submissions", "POST", {
    templateId: 71,
    values: { kind: "Other" },
  });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.fieldErrors.detail);
  assert.equal(writes.length, 0);
  const good = await request("form-submissions", "POST", {
    templateId: 71,
    values: { kind: "Standard", detail: "stale" },
    submittedById: 999,
  });
  assert.equal(good.status, 201);
  assert.equal(writes[0].submittedById, 11);
  assert.deepEqual(writes[0].fieldSnapshot, fields);
  assert.deepEqual(writes[0].values, { kind: "Standard" });
});
test("Draft and Archived templates cannot accept submissions", async () => {
  for (const status of ["Draft", "Archived"]) {
    const writes = fakeDb([[{ ...template, status }]]);
    assert.equal(
      (
        await request("form-submissions", "POST", {
          templateId: 71,
          values: {},
        })
      ).status,
      400,
    );
    assert.equal(writes.length, 0);
  }
});
test("draft, publish and edit preserve template ID, existing field keys and original creator", async () => {
  const writes = fakeDb([[template], [template]]);
  for (const status of ["Draft", "Published"]) {
    const result = await request("form-templates/71", "PATCH", {
      name: "Renamed",
      status,
      createdById: 999,
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.id, 71);
    assert.equal(result.body.createdById, 11);
    assert.equal(result.body.fields[0].key, "original_key");
  }
  assert.equal(writes.length, 2);
  assert.equal(writes[0].createdById, undefined);
});
test("anonymous, unapproved, absent grants and view-only writes are denied; deletion stays super-admin only", async () => {
  const writes = fakeDb();
  for (const identity of [
    null,
    { ...user, status: "pending" },
    { ...user, moduleAccess: [] },
  ])
    assert.ok(
      [401, 403].includes(
        (await request("form-templates", "GET", undefined, identity)).status,
      ),
    );
  const viewer = { ...user, moduleViewOnly: ["facility_management"] };
  for (const [path, method] of [
    ["form-templates", "POST"],
    ["form-templates/71", "PATCH"],
    ["form-submissions", "POST"],
    ["form-submissions/9", "DELETE"],
    ["bookings", "POST"],
  ])
    assert.equal((await request(path, method, {}, viewer)).status, 403);
  assert.equal((await request("form-templates/71", "DELETE")).status, 403);
  assert.equal(writes.length, 0);
});
test("booking creation retains the attached submission relationship and existing clash check", async () => {
  const payload = {
    resourceId: 2,
    purpose: "Meeting",
    startDate: "2026-11-01",
    startTime: "09:00",
    endDate: "2026-11-01",
    endTime: "10:00",
    status: "Pending",
    formSubmissionId: 91,
  };
  const writes = fakeDb([[{ id: 2, name: "Room", active: true }], []]);
  assert.equal((await request("bookings", "POST", payload)).status, 201);
  assert.equal(writes[0].formSubmissionId, 91);
  fakeDb([[{ id: 2, name: "Room", active: true }], [{ ...payload, id: 99 }]]);
  assert.equal((await request("bookings", "POST", payload)).status, 409);
});

test("legacy dropdown definitions are not retroactively tightened and arbitrary stable keys validate safely", () => {
  assert.equal(
    insertFacilityFormTemplateSchema.safeParse({
      ...template,
      fields: [
        field("old_choice", {
          type: "select",
          options: ["A", "A"],
          validation: undefined,
        }),
      ],
    }).success,
    true,
  );
  for (const key of ["constructor", "__proto__", "toString"]) {
    assert.deepEqual(formDefinitionErrors([field(key)]), {});
    assert.equal(
      Object.keys(validateFormValues([field(key, { required: true })], {}))
        .length,
      1,
    );
  }
});
