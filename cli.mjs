import { execute, replay, validate } from "./src/fallback.ts";
import { checkHosted, preflight } from "./src/preflight.ts";
import { backtest } from "./src/routing.ts";
import { readFileSync, writeFileSync, openSync, closeSync } from "node:fs";
import { hash } from "./proof.mjs";
import { parseArgs } from "node:util";
import { parse, summarize, choose } from "./src/engine.ts";
import { batch as newBatch, collect } from "./collect.mjs";
import { combine, jobs, plan } from "./src/collector.ts";
import { demo } from "./src/demo.ts";
import { version, suite, runs, groups } from "./src/cases.ts";
const usage = `Relay | local provider evaluation
  node cli.mjs preflight config.json [--snapshot catalog.json] [--out prices.json]
  node cli.mjs route config.json --out decisions.json [--retry same|guided --authorize-requests N]
  node cli.mjs replay paired.json [--primary Name --backup Name --guard rules|schema --deadline 3000]
  node cli.mjs demo [--out paired.json]
  node cli.mjs plan config.json [--out request-plan.json]
  node cli.mjs capture config.json baseline|candidate --out run.json [--authorize-requests N]
  node cli.mjs pair baseline.json candidate.json --out paired.json
  node cli.mjs check paired.json [--floor 90 --limit 1200 --workload all --max-drop 5 --endpoint Name]
Capture is dry by default. Supply the exact maximum request count. Only hosted inference needs OPENROUTER_API_KEY.
Check exits 2 when release policy fails. Local runs rank by latency, hosted runs by cost.
Use a new output path. Existing files are never overwritten.`;
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const summary = ({ rows, ...rest }) => rest;
function failure(msg) {
  throw new Error(msg);
}
async function ready(p) {
  if (p.transport) return true;
  const report = await checkHosted(p);
  if (report.ok) return true;
  console.error(JSON.stringify(report, null, 2));
  process.exitCode = 2;
  return false;
}
async function main() {
  const {
    positionals: [cmd, arg, second, ...extra],
    values: v,
  } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(
      [
        "snapshot",
        "out",
        "primary",
        "backup",
        "guard",
        "deadline",
        "retry",
        "authorize-requests",
        "endpoint",
        "floor",
        "limit",
        "workload",
        "max-drop",
      ].map((k) => [k, { type: "string" }]),
    ),
  });
  if (!cmd || cmd === "help") {
    console.log(usage);
    return;
  }
  if (extra.length) failure("Unexpected arguments.");
  if (v.snapshot !== undefined && cmd !== "preflight")
    failure("A saved catalog can only be used for offline preflight.");
  function out(value) {
    const text = JSON.stringify(value, null, 2) + "\n";
    if (v.out) writeFileSync(v.out, text, { flag: "wx", mode: 0o600 });
    else process.stdout.write(text);
  }
  switch (cmd) {
    case "preflight": {
      const p = plan(read(arg));
      if (second) failure(usage);
      const report = v.snapshot !== undefined ? preflight(p, read(v.snapshot)) : await checkHosted(p);
      out(report);
      if (!report.ok) process.exitCode = 2;
      return;
    }
    case "route":
    case "replay": {
      const input = read(arg),
        p = cmd === "route" ? plan(input) : null;
      const names = p ? p.endpoints.map((x) => x.name) : parse(input).providers;
      const policy = {
        primary: v.primary ?? names[0],
        backup: v.backup ?? names[1],
        guard: v.guard ?? "rules",
        deadline: Number(v.deadline ?? 3000),
      };
      validate(policy, names);
      const group = v.workload ?? "all",
        retry = v.retry ?? "same";
      if (!["all", ...groups].includes(group) || !["same", "guided"].includes(retry))
        failure("Unknown workload or retry mode.");
      if (!p) {
        if (retry !== "same") failure("Guided retries require new inference.");
        return out({
          mode: "replay",
          origin: input.origin,
          model: input.model,
          group,
          ...replay(parse(input), group, "candidate", policy),
        });
      }
      const bound = 2 * suite.filter((x) => group === "all" || x.group === group).length;
      if (!v["authorize-requests"]) {
        console.log("Dry run. Up to " + bound + " requests. No network access.");
        return;
      }
      if (v["authorize-requests"] !== String(bound) || !v.out)
        failure("Require a new output file and exact maximum request count.");
      const key = p.transport ? "" : process.env.OPENROUTER_API_KEY;
      if (!p.transport && !key) failure("No key configured. No requests sent.");
      if (!(await ready(p))) return;
      const fd = openSync(v.out, "wx", 0o600);
      const result = {
        version: "relay.route.v1",
        mode: "conditional",
        started: new Date().toISOString(),
        plan: p,
        hash: hash(p),
        group,
        retry,
        policy,
        complete: false,
        records: [],
      };
      try {
        result.summary = await execute(
          p,
          policy,
          group,
          key,
          fetch,
          (r) => result.records.push(r),
          retry === "guided",
        );
        result.complete = true;
      } finally {
        writeFileSync(fd, JSON.stringify(result) + "\n");
        closeSync(fd);
      }
      return;
    }
    case "demo":
      return out(demo());
    case "plan":
    case "capture": {
      const p = plan(read(arg)),
        list = jobs(p);
      if (cmd === "plan") return out({ hash: hash(p), count: list.length, requests: list });
      if (!runs.includes(second) || !v.out) failure(usage);
      if (!v["authorize-requests"]) {
        console.log("Dry run. " + list.length + " planned requests. No network access.");
        return;
      }
      if (v["authorize-requests"] !== String(list.length))
        failure("Wrong request limit. Aborting before network access.");
      const key = p.transport ? "" : process.env.OPENROUTER_API_KEY;
      if (!p.transport && !key) failure("No key configured. No requests sent.");
      if (!(await ready(p))) return;
      const fd = openSync(v.out, "wx", 0o600);
      const batch = newBatch(p, second);
      try {
        await collect(batch, key);
      } finally {
        writeFileSync(fd, JSON.stringify(batch) + "\n");
        closeSync(fd);
      }
      return;
    }
    case "pair":
      return out(combine(read(arg), read(second), hash));
    case "check": {
      const input = read(arg),
        data = parse(input),
        group = v.workload ?? "all";
      if (input.origin === "recorded" && input.plan && input.hash !== hash(plan(input.plan)))
        failure("Plan digest mismatch.");
      const floor = Number(v.floor ?? 90),
        limit = Number(v.limit ?? 1200),
        maxDrop = Number(v["max-drop"] ?? 5);
      if (
        ![floor, limit, maxDrop].every(Number.isFinite) ||
        floor < 0 ||
        floor > 100 ||
        limit <= 0 ||
        maxDrop < 0 ||
        maxDrop > 100 ||
        !["all", ...groups].includes(group)
      )
        failure("Invalid policy.");
      const stats = summarize(data, group, "candidate");
      const goal = data.structured ? "latency" : "cost";
      const eligible = choose(stats, floor, limit, goal, "pass");
      const target = v.endpoint ? stats.find((r) => r.provider === v.endpoint) : eligible[0];
      if (v.endpoint && !target) failure("Unknown endpoint.");
      const reasons = [];
      if (!target || !eligible.includes(target))
        reasons.push("No eligible route for this selection.");
      if (target && target.delta < -maxDrop)
        reasons.push("Success rate regression exceeds the allowed percentage points.");
      const ok = !reasons.length;
      out({
        version,
        origin: data.origin,
        model: data.model,
        group,
        policy: { floor, limit, maxDrop, goal },
        target: target?.provider ?? null,
        ok,
        reasons,
        workloadBacktest: backtest(data, { floor, limit, goal, gate: "pass" }),
        stats: stats.map(summary),
      });
      if (!ok) process.exitCode = 2;
      return;
    }
    default:
      failure(usage);
  }
}
main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
