import { deepStrictEqual as equal, ok } from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { digest } from "./proof.mjs";
import { plan, jobs, collectOne } from "./src/collector.ts";
import { suite } from "./src/cases.ts";
import { heldCases } from "./src/holdout.ts";
import { contract, inspect } from "./src/engine.ts";
import { violation, recovery } from "./src/fallback.ts";
import { deterministic } from "./src/deterministic.ts";

const config = plan(JSON.parse(readFileSync("examples/local.json", "utf8")));
equal(config.transport, "loopback");
equal(config.endpoints.map(e => e.name), ["Ollama","llama.cpp"]);
const deadline = 3000;
const seed = "relay-holdout-1";
const rank = (s) => digest([seed, s.id]);
const ordered = [...heldCases].sort((a,b) => rank(a).localeCompare(rank(b)));
const inputs = ordered.map(({name, prompt, id}) => {
  // Derive field types from the old development schema, never the held-out key.
  const schema = suite.find(s => s.name === name);
  const [primary, backup] = jobs(config, [{...schema, prompt, id}]);
  const branches = parseInt(digest([seed,id,"branch"])[0],16) % 2
    ? ["same","guided"] : ["guided","same"];
  return {name, prompt, id, schema:contract(schema), primary, backup, branches};
});
const files = ["src/fallback.ts","src/deterministic.ts","src/collector.ts","src/engine.ts",
  "src/cases.ts","src/holdout.ts","trial.mjs","proof.mjs","docs/holdout-plan.md"];
export const freeze = {
  version: "relay.holdout.1", seed, deadline, config, maxRequests: inputs.length * 3,
  fixtures: digest(heldCases), requests: digest(inputs),
  sources: Object.fromEntries(files.map(f => [f, digest(readFileSync(f,"utf8"))])),
};
export function verifyFreeze() {
  equal(freeze, JSON.parse(readFileSync("examples/holdout-lock.json","utf8")));
}

function check(input, sample) {
  const v = inspect(input.schema, sample.response, true);
  return {
    status: v.status,
    reason: v.schema ? violation(input, v.actual) : "Invalid or missing response",
  };
}

// Walking the same decision tree during offline audit also checks omitted or extra retries.
export async function trial(attempt, emit) {
  let errors = 0;
  for (const input of inputs) {
    const {id,name,prompt,primary,backup,branches} = input;
    const rules = deterministic(name, prompt);
    const calls = [];
    async function run(arm,job,budget) {
      const {sample, elapsed} = await attempt(arm,job,budget, (s) => check(input,s));
      equal([sample.id,sample.provider,sample.run], [id,job.provider,"candidate"]);
      ok(Number.isFinite(elapsed) && Number.isFinite(sample.ms) && elapsed >= sample.ms && sample.ms > 0);
      if (sample.response && !sample.response.error) {
        equal([sample.response.model,sample.response.provider],[config.model,job.provider]);
      } else ok(sample.error || sample.response?.error);
      const {status,reason} = check(input,sample);
      errors = status === "error" ? errors + 1 : 0;
      if (errors >= 3) throw Error("Three consecutive request failures.");
      const call = {arm, request:digest(job.request), sample, elapsed,
        reason: elapsed > budget ? "Deadline exceeded" : reason};
      calls.push(call);
      return call;
    }
    const first = await run("first",primary,deadline);
    const remaining = deadline - first.elapsed;
    if (first.reason && remaining >= 1) {
      for (const arm of branches) {
        const job = arm === "guided" ? recovery(backup,name,first.reason) : backup;
        await run(arm,job,remaining);
      }
    }
    emit({id,rules,calls});
  }
}

export async function capture(file, limit) {
  verifyFreeze();
  equal(limit,String(freeze.maxRequests));
  const save = (record,flag) => writeFileSync(file,JSON.stringify(record)+"\n",{flag,mode:0o600});
  save({lock:digest(freeze),started:new Date().toISOString()},"wx");
  let count = 0;
  await trial(async (_arm,job,budget,validate) => {
    const start = performance.now();
    const sample = await collectOne(job,"candidate","",fetch,Math.floor(budget));
    validate(sample);
    return {sample,elapsed:performance.now()-start};
  }, row => {
    save(row,"a");
    if (++count % 12 === 0) console.log(count,"of",inputs.length);
  });
  save({complete:true,finished:new Date().toISOString()},"a");
}
