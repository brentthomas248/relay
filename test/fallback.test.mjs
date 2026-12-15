import { test } from "node:test";
import assert from "node:assert/strict";
import { contract, inspect, parse } from "../src/engine.ts";
import { suite } from "../src/cases.ts";
import { execute, replay, violation } from "../src/fallback.ts";
import { collectOne, jobs, plan, catalog } from "../src/collector.ts";
import { demo } from "../src/demo.ts";

const policy = { primary: "Cobalt", backup: "Juniper", guard: "rules", deadline: 3000 };
const data = parse(demo());
const p = plan({
  model: "test/abc",
  endpoints: [
    { slug: "a", name: "Cobalt" },
    { slug: "b", name: "Juniper" },
  ],
});
test("replay spends only on attempted calls and accounts for sequential time", () => {
  const r = replay(data, "Invoices", "candidate", policy);
  assert.deepEqual([r.direct, r.correct, r.retried, r.escaped, r.abstained], [8, 16, 8, 0, 0]);
  const first = r.rows[0];
  assert.equal(first.ms, first.attempts[0].ms + first.attempts[1].ms);
  assert.equal(first.cost, first.attempts[0].cost + first.attempts[1].cost);
  const s = replay(data, "Invoices", "candidate", { ...policy, guard: "schema" });
  assert.deepEqual([s.retried, s.escaped], [0, 8]);
});
test("the runtime schema exposes no reference values, correct answers satisfy all rules", () => {
  for (const spec of suite) assert.equal(violation(spec, spec.expected), null);
  assert.deepEqual(contract(suite[0]).fields, {
    sku: "string",
    quantity: "integer",
    action: "string",
  });
  assert.equal(violation(suite[0], { ...suite[0].expected, action: "review" }), null);
  assert.match(violation(suite[16], { decision: "approve", cents: 3000 }), /balance/);
  assert.match(violation(suite[32], { team: "billing", priority: "high" }), /escalation/);
});
test("abstain on duplicate mistakes, invalid plans and expired attempts", () => {
  const r = replay(data, "Invoices", "candidate", { ...policy, deadline: 1 });
  assert.deepEqual([r.retried, r.abstained, r.correct], [0, 16, 0]);
  assert.throws(() => replay(data, "all", "candidate", { ...policy, primary: "Juniper" }));
  const broken = demo();
  const first = broken.records.find(
    (x) => x.provider === "Juniper" && x.run === "candidate" && x.id === "REC-01",
  );
  first.response.choices[0].message.tool_calls[0].function.arguments = "{}";
  assert.equal(replay(parse(broken), "Invoices", "candidate", policy).abstained, 1);
});
test("live fallback uses independent request guard and never forwards first output", async () => {
  const seen = [],
    records = [];
  const out = await execute(
    p,
    policy,
    "Invoices",
    "dummy",
    async (_, opts) => {
      const req = JSON.parse(opts.body),
        provider = req.provider.only[0] === "a" ? "Cobalt" : "Juniper";
      const i = suite.findIndex((s) => req.messages[0].content.includes(s.prompt));
      seen.push([provider, i]);
      assert.ok(!req.messages[0].content.includes("private-output"));
      const response = structuredClone(
        demo().records.find(
          (x) => x.id === suite[i].id && x.provider === provider && x.run === "candidate",
        ).response,
      );
      response.model = p.model;
      response.choices[0].message.content = "private-output";
      return Response.json(response);
    },
    (r) => records.push(r),
    true,
  );
  assert.equal(out.correct, 16);
  assert.equal(records.length, 24);
  assert.equal(seen.filter(([n]) => n === "Juniper").length, 8);
});
test("local API never receives a bearer token or hosted parameters", async () => {
  const local = plan({
    model: "local:test",
    transport: "loopback",
    endpoints: p.endpoints.map((e, i) => ({ ...e, port: 8080 + i })),
  });
  const [job] = jobs(local);
  const r = await collectOne(job, "baseline", "dummy", async (url, opts) => {
    assert.equal(url, "http://127.0.0.1:8080/v1/chat/completions");
    assert.ok(!JSON.stringify(opts).includes("dummy"));
    assert.equal(JSON.parse(opts.body).provider, undefined);
    return Response.json({
      model: "local:test",
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify(suite[0].expected) } }],
    });
  });
  assert.ok(inspect(contract(suite[0]), r.response, true).schema);
  assert.ok(!inspect(contract(suite[0]), r.response).schema);
  assert.throws(() => plan({ ...local, transport: "other" }));
  assert.throws(() =>
    plan({ ...local, endpoints: local.endpoints.map((x) => ({ ...x, port: 8080 })) }),
  );
});
test("catalog rejects unsupported function selection even when tools are advertised", () => {
  const endpoints = p.endpoints.map((x) => ({
    tag: x.slug,
    provider_name: x.name,
    status: 0,
    supported_parameters: ["tools", "tool_choice", "max_tokens", "temperature"],
    supports_tool_choice: { function: true },
    pricing: { prompt: "0", completion: "0.000002" },
  }));
  const body = { data: { id: p.model, endpoints } };
  assert.equal(catalog(p, body)[0].outputUSDPerMillion, 2);
  endpoints[1].supports_tool_choice.function = false;
  assert.throws(() => catalog(p, body), /Named tool/);
});
