import { grade, quantile, type Sample } from "./engine.ts";
import type { Fields } from "./cases.ts";
import type { HeldCase } from "./holdout.ts";

type Call = { arm: "first" | "same" | "guided"; sample: Sample; reason: string | null };
export const methods = ["first", "guard", "same", "guided", "rules"] as const;
type Method = typeof methods[number];

export function score(spec: HeldCase, rules: Fields | null, calls: Call[]) {
  const first = calls[0];
  const read = (call: Call) => {
    const { actual, pass } = grade(spec, call.sample.response, true);
    return { actual, pass, reason: call.reason, ms: call.sample.ms };
  };
  const direct = read(first);
  const guarded = first.reason ? null : direct.pass;
  const backup = (arm: Call["arm"]) => {
    const c = calls.find(x => x.arm === arm);
    return c ? read(c) : null;
  };
  const same = backup("same");
  const guided = backup("guided");
  const routed = (retry: ReturnType<typeof backup>) =>
    retry ? (retry.reason ? null : retry.pass) : guarded;
  const result: Record<Method, boolean | null> = {
    first: direct.actual && direct.reason !== "Deadline exceeded" ? direct.pass : null,
    guard: guarded,
    same: routed(same),
    guided: routed(guided),
    rules: rules && grade(spec, {
      choices: [{finish_reason: "stop", message: {content: JSON.stringify(rules)}}],
    }, true).pass,
  };
  const { id, format, group, prompt, expected } = spec;
  return { id, format, group, prompt, expected, direct, same, guided, rules, result };
}

export type Scored = ReturnType<typeof score>;
export function summarizeHoldout(rows: Scored[]) {
  const count = (test: (r: Scored) => boolean) => rows.filter(test).length;
  const totals = methods.map(method => {
    const times = rows.map(r => {
      const retry = method === "same" || method === "guided" ? r[method] : null;
      return r.direct.ms + (retry?.ms ?? 0);
    });
    const held = count(r => r.result[method] === null);
    const correct = count(r => r.result[method] === true);
    const returned = rows.length - held;
    const retries = method === "guided" || method === "same" ? count(r => !!r[method]) : 0;
    return {
      method, correct, wrong: returned - correct, held, returned,
      calls: method === "rules" ? 0 : rows.length + retries,
      p95: method === "rules" ? null : quantile(times, 0.95),
      gainedVsFirst: count(r => r.result.first !== true && r.result[method] === true),
      lostVsFirst: count(r => r.result.first === true && r.result[method] !== true),
    };
  });
  return {
    total: rows.length, totals,
    retried: count(r => !!r.same),
    sameExact: count(r => !!r.same?.pass),
    guidedExact: count(r => !!r.guided?.pass),
    rawWins: count(r => !!r.guided?.pass && !r.same?.pass),
    rawLosses: count(r => !!r.same?.pass && !r.guided?.pass),
    guidedWithheld: count(r => !!r.guided?.pass && r.result.guided === null),
    guidedWins: count(r => r.result.guided === true && r.result.same !== true),
    guidedLosses: count(r => r.result.guided !== true && r.result.same === true),
    guidedNewErrors: count(r => r.result.guided === false && r.result.same !== false),
    guidedPreventedErrors: count(r => r.result.guided !== false && r.result.same === false),
  };
}
