import { test } from "node:test";
import assert from "node:assert/strict";
import { claimOverrideKey, persistedClaimOverrides } from "./mcs-claim-overrides";

test("saved quantities follow the worker when rows move", () => {
  assert.equal(claimOverrideKey({ id: 7 }, 0, "direct:9"), claimOverrideKey({ id: 7 }, 6, "direct:9"));
});

test("saving new workers remaps their quantities to persisted entry IDs", () => {
  const result = persistedClaimOverrides([{ id: 7 }, { id: 8 }], { "new:0:direct:9": 0.5, "entry:8:fixed:0": 1, "entry:999:fixed:0": 12 });
  assert.deepEqual(result, { "entry:7:direct:9": 0.5, "entry:8:fixed:0": 1 });
});

test("quantities from unnamed or removed workers are discarded", () => {
  assert.deepEqual(persistedClaimOverrides([{}], { "new:0:direct:9": 1, "entry:7:direct:9": 2 }), {});
});
