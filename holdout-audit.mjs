import { deepStrictEqual as equal, ok } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { digest } from "./proof.mjs";
import { trial, freeze, verifyFreeze } from "./trial.mjs";
import { formats, heldCases } from "./src/holdout.ts";
import { groups } from "./src/cases.ts";
import { score, summarizeHoldout } from "./src/holdout-score.ts";

export async function auditHoldout(text) {
  verifyFreeze();
  const [header, ...records] = text.trim().split("\n").map(line => JSON.parse(line));
  const footer = records.pop();
  equal(header.lock, digest(freeze));
  equal(footer.complete, true);
  ok(Date.parse(footer.finished) >= Date.parse(header.started));
  equal(records.length, heldCases.length);
  let i = 0, j = 0;
  await trial(async () => {
    const { sample, elapsed } = records[i].calls[j++];
    return { sample, elapsed };
  }, row => {
    equal(row, records[i++]);
    j = 0;
  });
  const rows = records.map(({id, rules, calls}) =>
    score(heldCases.find(s => s.id === id), rules, calls));
  const slices = [...formats, ...groups].map(label => [
    label, summarizeHoldout(rows.filter(r => r.format === label || r.group === label)),
  ]);
  return {
    lock: header.lock, evidence: digest(records), started: header.started, finished: footer.finished,
    calls: records.reduce((sum, r) => sum + r.calls.length, 0),
    overall: summarizeHoldout(rows), slices: Object.fromEntries(slices), rows,
  };
}

export function readHoldout(path = "examples/observations/holdout.jsonl") {
  return auditHoldout(readFileSync(path,"utf8"));
}
