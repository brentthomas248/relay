import { test } from "node:test";
import assert from "node:assert/strict";
import { backtest } from "../src/routing.ts";
import { parse } from "../src/engine.ts";
import { demo } from "../src/demo.ts";
const data = parse(demo());
const policy = { floor: 90, limit: 1200, goal: "cost", gate: "pass" };
test("freeze the original choices before measuring drift by workload", () => {
  const results = backtest(data, policy);
  assert.deepEqual(
    results.map((r) => r.baseline.provider),
    ["Cobalt", "Cobalt", "Cobalt"],
  );
  assert.deepEqual(
    results.map((r) => r.stillEligible),
    [false, true, true],
  );
  assert.deepEqual(
    results.map((r) => r.suggested.provider),
    ["Juniper", "Cobalt", "Cobalt"],
  );
  assert.equal(results[0].baseline.success, 16);
  assert.equal(results[0].held.success, 8);
  assert.equal(results[0].suggested.success, 15);
});
test("an empty policy never fills in the baseline from a later run", () => {
  for (const r of backtest(data, { ...policy, limit: 1 })) {
    assert.equal(r.held, null);
    assert.equal(r.suggested, null);
    assert.equal(r.stillEligible, null);
  }
});

import { handoff } from "../src/handoff.ts";
test("a handoff pairs both directions identically without copying raw provider metadata", () => {
  const copy = demo();
  for (const r of copy.records) r.response.metadata = "unrelated private field";
  const d = parse(copy);
  const [baseline, candidate] = d.rows.filter(
    (r) => r.spec.id === "REC-01" && r.provider === "Cobalt",
  );
  const report = handoff(d, baseline);
  assert.equal(handoff(d, candidate), report);
  assert.match(report, /16\/16 baseline.*8\/16 candidate/);
  assert.match(report, /BX-170/);
  assert.doesNotMatch(report, /unrelated private field/);
});
