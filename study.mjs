import { audit } from "./audit.mjs";
import { readFileSync } from "node:fs";
import { combine } from "./src/collector.ts";
import { hash } from "./proof.mjs";
import { parse } from "./src/engine.ts";
import { detect } from "./src/signals.ts";
export function study() {
  const read = (name) =>
    JSON.parse(readFileSync("examples/observations/" + name + ".json", "utf8"));
  const baseline = read("baseline");
  const runs = ["candidate", "round-2", "round-3"].map((n) => combine(baseline, read(n), hash));
  const measured = ["same", "guided"].map((n) => {
    const d = read(n);
    if (
      !d.complete ||
      d.retry !== n ||
      d.hash !== hash(d.plan) ||
      d.hash !== baseline.hash ||
      d.records.length !== d.summary.attempts
    )
      throw Error("Inconsistent experiment.");
    audit(d);
    return d;
  });
  return { paired: runs[0], history: runs.map((r) => detect(parse(r))), measured };
}
