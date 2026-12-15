import test from "node:test";
import assert from "node:assert/strict";
import { suite } from "../src/cases.ts";
import { demo } from "../src/demo.ts";
import { parse, grade, summarize, choose, quantile } from "../src/engine.ts";
const stats = (cap = demo()) => summarize(parse(cap), "all", "candidate");
test("repeatable fixtures, distinct seed timings", () => {
  assert.deepEqual(demo(), demo());
  assert.notDeepEqual(demo(1), demo());
});
test("schema-only admits cheap silent corruption and strict policies can abstain", () => {
  const data = stats(),
    [c, j, e, v] = data;
  assert.deepEqual([c.success, c.formed, c.losses, c.wins, c.p], [39, 47, 8, 0, 1 / 128]);
  assert.deepEqual([j.success, e.success, v.success], [46, 48, 45]);
  assert.equal(choose(data, 90, 1200, "cost", "schema")[0], c);
  assert.equal(choose(data, 90, 1200, "cost", "pass")[0], j);
  assert.equal(choose(data, 90, 1200, "latency", "pass")[0], v);
  assert.equal(choose(data, 100, 1200, "cost", "pass").length, 0);
  assert.equal(choose(data, 100, 1800, "cost", "pass")[0], e);
});
test("matched by case ID, not arrival order", () => {
  const cap = demo(),
    d = parse(cap);
  cap.records.reverse();
  assert.deepEqual(stats(cap), stats());
  const x = summarize(d, "Invoices", "candidate")[0];
  assert.deepEqual([x.losses, x.success, x.formed, x.delta], [8, 8, 16, -50]);
  assert.ok(x.interval[0] < 50 && x.interval[1] > 50);
});
test("timeouts count against task success and availability, no missing price imputation", () => {
  const cap = demo();
  Object.assign(cap.records[192], { response: null, error: "timeout", ms: 3000 });
  const x = stats(cap)[0];
  assert.equal(x.cost, null);
  assert.equal(x.availability, (100 * 47) / 48);
  assert.equal(x.n, 48);
  assert.equal(x.timed, 47);
});
test("wrong but well-formed completions still cost money", () => {
  const cap = demo();
  for (const r of cap.records) r.response.usage.cost = 0.001;
  assert.ok(Math.abs(stats(cap)[0].cost - 48 / 39) < 1e-9);
});
test("nearest rank and no invented timing", () => {
  assert.equal(quantile([1, 4, 2, 3], 0.95), 4);
  const cap = demo();
  cap.records.forEach((r) => delete r.firstMs);
  assert.equal(stats(cap)[0].speed, null);
});
for (const [problem, mutate] of Object.entries({
  fallback: (x) => (x.records[0].response.provider = "wrong"),
  model: (x) => (x.records[0].response.model = "wrong"),
  duplicates: (x) => (x.records[0] = x.records[1]),
  absent: (x) => x.records.pop(),
  negative: (x) => (x.records[2].response.usage.cost = -1),
  duration: (x) => (x.records[1].ms = 0),
  impossible: (x) => (x.records[0].firstMs = 999999),
  unsafe: (x) => (x.providers[0] = "<script>"),
  mismatch: (x) => (x.version = "unknown"),
})) {
  test("reject " + problem, () => {
    const cap = demo();
    mutate(cap);
    assert.throws(() => parse(cap));
  });
}
for (const [problem, mutate] of Object.entries({
  broken: (f) => (f.arguments = "{"),
  array: (f) => (f.arguments = "[]"),
  wrongTool: (f) => (f.name = "other"),
  extra: (f) => (f.arguments = JSON.stringify({ ...suite[0].expected, foo: 2 })),
  enum: (f) => (f.arguments = JSON.stringify({ ...suite[0].expected, action: "approve" })),
  type: (f) => (f.arguments = JSON.stringify({ ...suite[0].expected, quantity: "12" })),
})) {
  test("invalid tool output: " + problem, () => {
    const b = demo().records[0].response;
    mutate(b.choices[0].message.tool_calls[0].function);
    assert.equal(grade(suite[0], b).status, "schema");
  });
}

import { argsOf, probe } from "../src/lab.ts";
test("a correction is scored without changing the observed call", () => {
  const d = parse(demo());
  const r = d.rows.find((x) => x.status === "wrong"),
    before = structuredClone(d);
  assert.equal(probe(r, argsOf(r)).status, "wrong");
  assert.equal(probe(r, "{").status, "schema");
  assert.ok(probe(r, JSON.stringify(r.spec.expected)).pass);
  assert.deepEqual(d, before);
});
