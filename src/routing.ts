import { groups } from "./cases.ts";
import { choose, summarize, type Dataset, type Goal, type Gate, type Summary } from "./engine.ts";

type Policy = { floor: number; limit: number; goal: Goal; gate: Gate };
function result(r: Summary | undefined) {
  return r
    ? { provider: r.provider, success: r.success, n: r.n, spend: r.spend, p95: r.p95 }
    : null;
}

// Choose using only baseline observations. Freeze that endpoint before examining the next run.
export function backtest(data: Dataset, policy: Policy) {
  const { floor, limit, goal, gate } = policy;
  const rank = (rows: Summary[]) => choose(rows, floor, limit, goal, gate);
  return groups.map((group) => {
    const baseline = rank(summarize(data, group, "baseline"))[0];
    const next = summarize(data, group, "candidate");
    const held = next.find((s) => s.provider === baseline?.provider);
    const eligible = rank(next);
    return {
      group,
      baseline: result(baseline),
      held: result(held),
      stillEligible: held ? eligible.includes(held) : null,
      suggested: result(eligible[0]),
    };
  });
}
