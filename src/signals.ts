import { groups } from "./cases.ts";
import { summarize, type Dataset } from "./engine.ts";

export const thresholds = { drop: 5, p95Ratio: 1.35, p95Extra: 150, costRatio: 1.2 };
export function detect(data: Dataset) {
  return ["all", ...groups].flatMap((group) => {
    const before = summarize(data, group, "baseline");
    return summarize(data, group, "candidate").map((r, i) => {
      const b = before[i],
        flags: string[] = [];
      if (r.delta < -thresholds.drop) flags.push("Accuracy");
      if (r.schema - b.schema < -thresholds.drop) flags.push("Schema");
      if (r.availability < b.availability) flags.push("Availability");
      if (r.p95 > b.p95 * thresholds.p95Ratio && r.p95 - b.p95 > thresholds.p95Extra)
        flags.push("Latency");
      if (b.spend !== null && r.spend === null) flags.push("Missing cost");
      if (b.cost !== null && r.cost !== null && r.cost > b.cost * thresholds.costRatio)
        flags.push("Cost");
      const lost = r.rows.flatMap((x, k) => (!x.pass && b.rows[k].pass ? [x.spec.id] : []));
      const metrics = (s: typeof r) => ({
        correct: s.success,
        n: s.n,
        availability: s.availability,
        schema: s.schema,
        p95: s.p95,
        cost: s.cost,
      });
      return {
        group,
        provider: r.provider,
        flags,
        lost,
        baseline: metrics(b),
        candidate: metrics(r),
      };
    });
  });
}
