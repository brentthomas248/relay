import { test } from "node:test";
import assert from "node:assert/strict";
import { jobs, plan, collectOne, combine } from "../src/collector.ts";
import { demo } from "../src/demo.ts";
const p = plan({
  model: "demo/example",
  endpoints: [
    { name: "Cobalt", slug: "a" },
    { name: "Ember", slug: "b" },
  ],
});
const list = jobs(p);
test("balanced order, pinned provider and no response identity leakage", async () => {
  assert.equal(list.length, 96);
  assert.deepEqual(
    list.slice(0, 4).map((j) => j.provider),
    ["Cobalt", "Ember", "Ember", "Cobalt"],
  );
  const row = await collectOne(list[0], "baseline", "dummy", async (url, opts) => {
    assert.equal(new URL(url).hostname, "openrouter.ai");
    assert.equal(opts.redirect, "error");
    assert.deepEqual(JSON.parse(opts.body).provider.only, ["a"]);
    return Response.json({
      model: p.model,
      provider: "Cobalt",
      choices: [],
      usage: { cost: 0 },
      secret: "dummy",
    });
  });
  assert.ok(!JSON.stringify(row).includes("dummy"));
});
test("refuse to credit the wrong provider and stop on account errors", async () => {
  await assert.rejects(
    collectOne(list[0], "candidate", "", async () =>
      Response.json({ model: p.model, provider: "Ember" }),
    ),
    /mismatch/,
  );
  await assert.rejects(
    collectOne(list[0], "candidate", "", async () => new Response("", { status: 402 })),
    /402/,
  );
});
test("malformed and failed calls remain in denominator", async () => {
  const record = (send) => collectOne(list[0], "baseline", "", send);
  assert.equal((await record(async () => new Response("{"))).error, "malformed");
  assert.equal((await record(async () => new Response("", { status: 503 }))).error, "http");
  assert.equal(
    (
      await record(async () => {
        throw Error();
      })
    ).error,
    "network",
  );
  const timeout = await collectOne(
    list[0],
    "candidate",
    "",
    async () => {
      await new Promise((r) => setTimeout(r, 10));
      throw Error();
    },
    1,
  );
  assert.equal(timeout.error, "timeout");
});
test("pairing requires matching request hash, complete batch and same model", () => {
  const batch = (run) => ({
    version: "relay.v1",
    run,
    plan: p,
    hash: "ok",
    records: demo()
      .records.filter((r) => r.run === run && ["Cobalt", "Ember"].includes(r.provider))
      .map((r) => ({ ...r, response: { ...r.response, model: p.model } })),
  });
  const a = batch("baseline"),
    b = batch("candidate");
  assert.equal(combine(a, b, () => "ok").records.length, 192);
  assert.throws(() => combine(a, b, () => "changed"), /Inputs changed/);
  b.records.pop();
  assert.throws(() => combine(a, b, () => "ok"), /Incomplete/);
});
