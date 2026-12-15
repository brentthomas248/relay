import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { demo } from "../src/demo.ts";
import { parse } from "../src/engine.ts";
import { detect } from "../src/signals.ts";

test("workload-specific regression survives improvements in unrelated cases", () => {
  const x = demo();
  for (const r of x.records.filter(
    (r) => r.run === "candidate" && r.provider === "Ember" && r.id === "REC-01",
  )) {
    r.response.choices[0].message.tool_calls[0].function.arguments = "{}";
    r.response.usage.cost = null;
  }
  const rows = detect(parse(x)).filter((r) => r.provider === "Ember");
  assert.ok(!rows[0].flags.includes("Accuracy"));
  assert.deepEqual(rows[1].lost, ["REC-01"]);
  assert.deepEqual(rows[1].flags, ["Accuracy", "Schema", "Missing cost"]);
});
test("monitor gates an active incident, persists deduplication, recovers and rejects drift", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "relay-watch-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const inbox = join(dir, "inbox"),
    state = join(dir, "state.json"),
    baseline = "examples/observations/baseline.json";
  mkdirSync(inbox);
  const run = () =>
    spawnSync(process.execPath, ["monitor.mjs", baseline, inbox, state], { encoding: "utf8" });
  const read = () => JSON.parse(readFileSync(state));
  assert.equal(run().status, 3);
  const base = JSON.parse(readFileSync(baseline));
  const next = {
    ...base,
    run: "candidate",
    started: "2030-01-01T00:00:00Z",
    records: base.records.map((r) => ({ ...r, run: "candidate" })),
  };
  const submit = (name, data) => writeFileSync(join(inbox, name + ".json"), JSON.stringify(data));
  submit("a", { ...next, records: next.records.map((r) => ({ ...r, ms: r.ms + 4000 })) });
  assert.equal(run().status, 2);
  assert.equal(read().history.length, 1);
  submit("dup", JSON.parse(readFileSync(join(inbox, "a.json"))));
  assert.equal(run().status, 2);
  assert.equal(read().history.length, 1);
  submit("b", { ...next, started: "2030-01-02T00:00:00Z" });
  assert.equal(run().status, 0);
  assert.equal(read().active.length, 0);
  assert.ok(read().history[1].recovered.length);
  submit("stale", { ...next, started: "2029-12-31T00:00:00Z" });
  submit("invalid", { ...next, hash: "bad" });
  assert.equal(run().status, 1);
  assert.equal(read().history.length, 2);
});
