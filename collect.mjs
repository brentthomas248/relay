import { hash } from "./proof.mjs";
import { version } from "./src/cases.ts";
import { jobs, collectOne } from "./src/collector.ts";

export function batch(plan, run) {
  return { version, run, plan, hash: hash(plan), started: new Date().toISOString(), records: [] };
}
export async function collect(batch, key, signal) {
  let consecutive = 0;
  for (const job of jobs(batch.plan)) {
    if (signal?.aborted) return false;
    const r = await collectOne(job, batch.run, key, fetch);
    batch.records.push(r);
    consecutive = r.error || r.response?.error ? consecutive + 1 : 0;
    if (consecutive >= 3)
      throw Error("Three consecutive errors. Partial file is ineligible for comparison.");
  }
  return true;
}
