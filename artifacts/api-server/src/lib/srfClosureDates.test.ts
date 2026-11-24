import assert from "node:assert/strict";
import { test } from "node:test";
import { applySrfClosureDates } from "./srfClosureDates";

const first = "2026-08-13";
const today = "2026-11-23";
const stamp = new Date("2026-08-13T01:00:00Z");

test("first completion seeds the closure and preserves a manually entered first date", () => {
  const patch: Record<string, unknown> = { srfSubmission: "Complete" };
  applySrfClosureDates({}, patch, today, stamp);
  assert.equal(patch.srfClosureDate, today);
  assert.equal(patch.srfClosedAt, stamp);
  const manual: Record<string, unknown> = { srfSubmission: "Complete", srfClosureDate: first };
  applySrfClosureDates({}, manual, today, stamp);
  assert.equal(manual.srfClosureDate, first);
});

test("a legacy closure amendment goes to the return date, never the original", () => {
  const patch: Record<string, unknown> = { srfClosureDate: today };
  applySrfClosureDates({ srfClosureDate: first }, patch, today);
  assert.equal(patch.returnCloseDate, today);
  assert.equal("srfClosureDate" in patch, false);
});

test("full form saves preserve an explicitly entered return date", () => {
  const patch: Record<string, unknown> = { srfClosureDate: first, returnCloseDate: today };
  applySrfClosureDates({ srfClosureDate: first }, patch, today);
  assert.deepEqual(patch, { returnCloseDate: today });
});

test("a full legacy form with an unchanged empty return still records the amendment", () => {
  const patch: Record<string, unknown> = { srfClosureDate: today, returnCloseDate: "" };
  applySrfClosureDates({ srfClosureDate: first, returnCloseDate: null }, patch, today);
  assert.deepEqual(patch, { returnCloseDate: today });
});

test("clearing or reopening cannot clear the first closure or its timestamp", () => {
  const patch: Record<string, unknown> = { srfSubmission: "Signed", srfClosureDate: null, srfClosedAt: null };
  applySrfClosureDates({ srfClosureDate: first, srfClosedAt: stamp, srfSubmission: "Complete" }, patch, today);
  assert.deepEqual(patch, { srfSubmission: "Signed" });
});

test("closing a returned SRF dates its return and retains the first timestamp", () => {
  const patch: Record<string, unknown> = { srfSubmission: "Complete", returnCloseDate: null };
  applySrfClosureDates({ srfClosureDate: first, srfClosedAt: stamp, srfSubmission: "Returned", returnCloseDate: null }, patch, today);
  assert.deepEqual(patch, { srfSubmission: "Complete", returnCloseDate: today });
});

test("marking a submission Returned preserves the first closure without dating another closure", () => {
  const patch: Record<string, unknown> = { srfSubmission: "Returned", srfClosureDate: first };
  applySrfClosureDates({ srfSubmission: "Complete", srfClosureDate: first, srfClosedAt: stamp }, patch, today);
  assert.deepEqual(patch, { srfSubmission: "Returned" });
});

test("resaving a closed SRF never invents a return", () => {
  const patch: Record<string, unknown> = { srfSubmission: "Complete", srfClosureDate: first };
  applySrfClosureDates({ srfClosureDate: first, srfSubmission: "Complete" }, patch, today);
  assert.equal("returnCloseDate" in patch, false);
});
