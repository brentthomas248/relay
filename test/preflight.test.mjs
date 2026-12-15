import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { plan } from "../src/collector.ts";
import { preflight, checkHosted } from "../src/preflight.ts";

const read = path => JSON.parse(readFileSync("examples/" + path + ".json", "utf8"));
const p = plan(read("openrouter"));
const before = read("catalog/before");
const after = read("catalog/after");

test("status changes do not imply lost function selection", () => {
  const baseline = preflight(p, before);
  assert.equal(baseline.ok, true);
  const current = preflight(p, after);
  assert.equal(current.ok, false);
  assert.equal(current.endpoints[0].ok, true);
  const endpoint = current.endpoints[1];
  assert.equal(endpoint.namedFunction, true);
  assert.equal(endpoint.status, -2);
  assert.deepEqual(endpoint.blockers, ["Catalog status -2 (expected 0)"]);
  assert.equal(endpoint.outputUSDPerMillion, 0.57);
});

test("independent blockers stay visible and mismatched inputs fail closed", () => {
  const snapshot = structuredClone(after);
  const record = snapshot.data.endpoints[1];
  record.supports_tool_choice.function = false;
  record.supported_parameters = [];
  record.pricing.prompt = "";
  const { blockers } = preflight(p, snapshot).endpoints[1];
  for (const detail of ["status", "function", "tools", "price"]) {
    assert.ok(blockers.some(s => s.includes(detail)));
  }
  snapshot.data.endpoints.push(record);
  assert.match(preflight(p, snapshot).endpoints[1].blockers[0], /ambiguous/i);
  snapshot.data.id = "wrong/model";
  assert.throws(() => preflight(p, snapshot));
  assert.throws(() => preflight(plan(read("local")), before));
});

test("metadata check uses no bearer token and rejects failed catalog responses", async () => {
  const calls = [];
  const result = await checkHosted(p, async (url, opts) => {
    calls.push(url);
    assert.equal(opts.redirect, "error");
    assert.equal(opts.headers, undefined);
    return Response.json(after);
  });
  assert.deepEqual(calls, [after.source]);
  assert.equal(result.ok, false);
  await assert.rejects(checkHosted(p, async () => new Response(null, {status:503})), /503/);
});

test("offline CLI exposes blocked routes separately from malformed snapshots", () => {
  for (const [name, exit] of [["before",0],["after",2]]) {
    const result = spawnSync(process.execPath, ["cli.mjs","preflight","examples/openrouter.json",
      "--snapshot","examples/catalog/" + name + ".json"], {encoding:"utf8",env:{}});
    assert.equal(result.status,exit,result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.ok,exit === 0);
    assert.equal(report.requestsPerRun,96);
  }
});

test("both hosted commands stop before POST and file creation on a blocked catalog", () => {
  const stub = `globalThis.fetch = async (url, opts) => {
    if (url !== ${JSON.stringify(after.source)} || opts.headers || opts.method) {
      throw Error("Unexpected request");
    }
    return Response.json(${JSON.stringify(after)});
  };`;
  for (const command of ["capture", "route"]) {
    const args = [command, "examples/openrouter.json"];
    if (command === "capture") args.push("baseline");
    const result = spawnSync(process.execPath, [
      "--import", "data:text/javascript," + encodeURIComponent(stub), "cli.mjs", ...args,
      "--authorize-requests", "96", "--out", "nonexistent-dir/output.json",
    ], {encoding:"utf8", env:{OPENROUTER_API_KEY:"fake-test-key"}});
    assert.equal(result.status, 2, result.stderr);
    assert.equal(JSON.parse(result.stderr).ok, false);
    assert.ok(!result.stderr.includes("fake-test-key"));
  }
});

test("an earlier passing snapshot cannot be substituted for a live gate", () => {
  for (const cmd of ["route", "capture"]) {
    const run = spawnSync(process.execPath, ["cli.mjs", cmd, "examples/openrouter.json",
      "--snapshot", "examples/catalog/before.json"], {encoding:"utf8", env:{}});
    assert.equal(run.status, 1);
    assert.match(run.stderr, /only be used for offline preflight/);
  }
});
