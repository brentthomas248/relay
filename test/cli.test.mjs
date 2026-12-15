import test from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const cli = (...args) =>
  spawnSync(process.execPath, ["cli.mjs", ...args], { encoding: "utf8", env: {} });
test("release check distinguishes regressions from invalid input, refuses overwrite", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "relay-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, "demo.json");
  assert.equal(cli("demo", "--out", file).status, 0);
  assert.equal(cli("demo", "--out", file).status, 1);
  const check = (...args) => cli("check", file, ...args);
  const good = check();
  assert.equal(good.status, 0);
  assert.equal(JSON.parse(good.stdout).target, "Juniper");
  const bad = check("--endpoint", "Cobalt", "--floor", "80");
  assert.equal(bad.status, 2);
  const report = JSON.parse(bad.stdout);
  assert.equal(report.reasons.length, 1);
  assert.match(report.reasons[0], /regression/);
  assert.equal(check("--floor", "invalid").status, 1);
  assert.equal(check("--floor", "100").status, 2);
});
test("network capture defaults to dry run and checks the exact attempt bound", () => {
  const config = "examples/plan.json";
  const output = JSON.parse(cli("plan", config).stdout);
  assert.equal(output.count, 96);
  const dest = join(tmpdir(), "relay-must-not-exist-" + process.pid + ".json");
  const run = (...args) => cli("capture", config, "baseline", "--out", dest, ...args);
  assert.match(run().stdout, /Dry run/);
  assert.match(run("--authorize-requests", "95").stderr, /Wrong request limit/);
  assert.match(run("--authorize-requests", "96").stderr, /No key/);
  assert.equal(existsSync(dest), false);
});
