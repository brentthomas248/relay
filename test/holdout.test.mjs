import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { suite } from "../src/cases.ts";
import { heldCases, formats } from "../src/holdout.ts";
import { score, summarizeHoldout } from "../src/holdout-score.ts";
import { auditHoldout, readHoldout } from "../holdout-audit.mjs";
import { trial, verifyFreeze } from "../trial.mjs";

test("48 new scenarios have three distinct presentations each and one fixed answer", () => {
  verifyFreeze();
  assert.equal(new Set([...suite,...heldCases].map(s => s.prompt)).size,192);
  assert.equal(new Set(heldCases.map(s => s.id)).size,144);
  const scenarios = new Set(heldCases.map(s => s.scenario));
  assert.equal(scenarios.size,48);
  for (const key of scenarios) {
    const variants = heldCases.filter(s => s.scenario === key);
    assert.deepEqual(variants.map(s => s.format),formats);
    for (const s of variants) assert.deepEqual(s.expected,variants[0].expected);
  }
});

test("both backups see the same remaining budget, no answer key or previous output", async () => {
  const seen = new Set();
  await trial(async (arm, job, budget) => {
    const text = job.request.messages[0].content;
    assert.equal(budget, arm === "first" ? 3000 : 2600);
    assert.equal(job.port, arm === "first" ? 11434 : 18542);
    assert.equal(text.startsWith("A previous attempt"), arm === "guided");
    assert.ok(!text.includes("secret-value") && !text.includes(job.id));
    assert.ok(!JSON.stringify(job.request).includes("expected"));
    const sample = {
      id: job.id, provider: job.provider, run: "candidate", ms: 390,
      response: { model: job.request.model, provider: job.provider,
        choices: [{ finish_reason: "stop", message: { content: "secret-value" } }] },
    };
    return {sample,elapsed:400};
  }, row => {
    assert.equal(row.calls.length,3);
    seen.add(row.calls[1].arm);
  });
  assert.equal(seen.size,2);
});

test("exact but withheld answers and wrong accepted answers count separately", () => {
  const spec = heldCases[0];
  const call = (arm, content, reason) => ({arm, reason, sample: { ms:50, response: {
    choices:[{finish_reason:"stop",message:{content:JSON.stringify(content)}}],
  }}});
  const wrong = {...spec.expected,action:"review"};
  const row = score(spec,wrong,[
    call("first",spec.expected,"Deadline exceeded"),
  ]);
  assert.deepEqual(row.result,{first:null,guard:null,same:null,guided:null,rules:false});
  const paired = score(spec,null,[
    call("first",spec.expected,"Order SKU mismatch"),
    call("same",wrong,null),
    call("guided",spec.expected,"Order SKU mismatch"),
  ]);
  assert.deepEqual(paired.result,{first:true,guard:null,same:false,guided:null,rules:null});
  const stats = summarizeHoldout([paired]);
  assert.equal(stats.guidedWithheld,1);
  assert.equal(stats.guidedPreventedErrors,1);
});

test("offline audit rejects truncation, reordering, invented baselines and changed routes", async () => {
  const lines = readFileSync("examples/observations/holdout.jsonl","utf8").trim().split("\n");
  for (const corrupt of [
    a => a.pop(),
    a => a.splice(2,1),
    a => a.splice(1,2,a[2],a[1]),
    a => { a[1].rules = { invented:true }; },
    a => { a[1].calls[0].request = "changed"; },
    a => { a[1].calls[0].sample.provider = "unknown"; },
    a => { a.find(r => r.calls?.length === 3).calls.pop(); },
  ]) {
    const records = lines.map(s => JSON.parse(s));
    corrupt(records);
    await assert.rejects(auditHoldout(records.map(r => JSON.stringify(r)).join("\n")));
  }
});

test("every reported outcome reconciles to the pinned first capture", async () => {
  const { evidence, calls, rows, overall, slices } = await readHoldout();
  assert.equal(evidence,"f5ac5af0fd0d693d90f91ca70c94a9329eca9c71e5fecadd73c0580ec8c32f74");
  assert.equal(calls,360);
  assert.deepEqual(overall.totals.map(t => [t.correct,t.wrong,t.held,t.calls]),[
    [74,70,0,144], [27,9,108,144], [27,9,108,252], [30,15,99,252], [96,0,48,0],
  ]);
  assert.deepEqual([overall.sameExact,overall.guidedExact,overall.guidedWithheld],[46,54,51]);
  assert.deepEqual([overall.guidedWins,overall.guidedLosses,overall.guidedNewErrors],[3,0,6]);
  assert.deepEqual([overall.rawWins,overall.rawLosses],[15,7]);
  assert.equal(slices.Refunds.guidedWins,3);
  assert.equal(slices.Invoices.guidedNewErrors,5);
  for (const r of rows) {
    assert.equal(r.result.guard,r.result.same);
    assert.equal(r.result.rules,r.format === "prose" ? null : true);
    if (r.format !== "original") assert.equal(r.result.guided,null);
  }
});
