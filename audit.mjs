// Reconstruct each saved decision from responses. No recorded success flag is trusted.
import { deepStrictEqual as equal, ok } from "node:assert";
import { grade, inspect, contract, quantile } from "./src/engine.ts";
import { violation, validate } from "./src/fallback.ts";
import { suite } from "./src/cases.ts";
import { plan } from "./src/collector.ts";
import { hash } from "./proof.mjs";
export function audit(d) {
  const p = plan(d.plan);
  equal(d.hash, hash(p));
  equal(d.complete, true);
  equal(d.version, "relay.route.v1");
  equal(d.policy, d.summary.policy);
  equal(p.transport, "loopback");
  validate(
    d.policy,
    p.endpoints.map((x) => x.name),
  );
  const { primary, backup, deadline, guard } = d.policy;
  const tasks = suite.filter((s) => d.group === "all" || s.group === d.group);
  ok(tasks.length);
  let cursor = 0;
  const rows = tasks.map((spec) => {
    const attempts = [];
    let ms = 0,
      directCorrect = false,
      correct = false,
      selected = null;
    for (const provider of [primary, backup]) {
      const r = d.records[cursor++];
      equal([r.id, r.run, r.provider], [spec.id, "candidate", provider]);
      const body = r.response;
      equal(body.model, p.model);
      equal(body.provider, provider);
      ok(Number.isFinite(r.ms) && r.ms > 0);
      ms += r.ms;
      const v = inspect(contract(spec), body, true);
      const reason =
        ms > deadline
          ? "Deadline exceeded"
          : !v.schema
            ? "Invalid or missing response"
            : guard === "rules"
              ? violation(spec, v.actual)
              : null;
      attempts.push({ provider, ms: r.ms, cost: body.usage?.cost ?? null, reason });
      const pass = grade(spec, body, true).pass;
      if (provider === primary) directCorrect = pass;
      if (!reason) {
        selected = provider;
        correct = pass;
        break;
      }
      if (deadline - ms < 1) break;
    }
    return { id: spec.id, attempts, ms, selected, correct, directCorrect, cost: null };
  });
  equal(cursor, d.records.length);
  const count = (predicate) => rows.filter(predicate).length;
  equal(d.summary, {
    policy: d.policy,
    total: rows.length,
    direct: count((x) => x.directCorrect),
    correct: count((x) => x.correct),
    retried: cursor - rows.length,
    attempts: cursor,
    rescued: count((x) => x.correct && !x.directCorrect),
    lost: count((x) => !x.correct && x.directCorrect),
    abstained: count((x) => !x.selected),
    escaped: count((x) => x.selected && !x.correct),
    p95: quantile(
      rows.map((x) => x.ms),
      0.95,
    ),
    spend: null,
    cost: null,
    rows,
  });
  return d.summary;
}
