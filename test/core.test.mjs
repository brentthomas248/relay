import { test } from "node:test";
import assert from "node:assert/strict";
import { suite, request } from "../src/cases.ts";
import { demo } from "../src/demo.ts";
import { parse, grade, summarize, choose, exactP } from "../src/engine.ts";
test("reference cases exercise boundaries and never expose the label", () => {
  assert.equal(new Set(suite.map((x) => x.id)).size, 48);
  assert.equal(new Set(suite.map((x) => x.prompt)).size, 48);
  assert.deepEqual(suite[0].expected, { sku: "BX-107", quantity: 12, action: "accept" });
  assert.deepEqual(suite[17].expected, { decision: "approve", cents: 923 });
  assert.equal(suite[18].expected.cents, 0);
  assert.equal(suite[34].expected.priority, "high");
  assert.equal(suite[42].expected.priority, "normal");
  const req = request(suite[0], "model", "one");
  assert.deepEqual(req.provider.only, ["one"]);
  assert.equal(req.provider.allow_fallbacks, false);
  assert.ok(!JSON.stringify(req).includes("expected"));
});
test("valid JSON and schema do not establish the task was done", () => {
  const data = parse(demo());
  const v = data.rows.find((x) => x.status === "wrong");
  assert.ok(v.schema && !v.pass && v.diff.length > 0);
  assert.equal(data.rows.length, 384);
  const record = demo().records[0];
  record.response.choices[0].message.tool_calls[0].function.arguments =
    '{"sku":"BX-107","quantity":true,"action":"accept"}';
  assert.equal(grade(suite[0], record.response).status, "schema");
});
test("paired exact tail", () => {
  assert.equal(exactP(0, 6), 0.03125);
  assert.equal(exactP(0, 0), 1);
});
test("abstain when every endpoint misses the target", () => {
  const stats = summarize(parse(demo()), "all", "candidate");
  assert.equal(choose(stats, 100, 1, "cost", "pass").length, 0);
});
