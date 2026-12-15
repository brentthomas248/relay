import { suite, type Fields, type Spec, type Run } from "./cases.ts";
import {
  quantile,
  contract,
  inspect,
  grade,
  object,
  type Dataset,
  type Inspection,
  type Sample,
} from "./engine.ts";
import { jobs, collectOne, type Job, type Plan } from "./collector.ts";

export type Policy = {
  primary: string;
  backup: string;
  deadline: number;
  guard: "schema" | "rules";
};
type Input = Pick<Spec, "name" | "prompt">;
type Observation = { provider: string; ms: number; cost: number | null; reason: string | null };
export function validate(policy: Policy, names: string[]) {
  if (
    policy.primary === policy.backup ||
    ![policy.primary, policy.backup].every((n) => names.includes(n))
  )
    throw Error("Select two distinct providers from the plan.");
  if (!Number.isInteger(policy.deadline) || policy.deadline < 1 || policy.deadline > 60000)
    throw Error("Deadline must be 1–60000 ms.");
  if (!["rules", "schema"].includes(policy.guard)) throw Error("Unknown routing guard.");
}
// Only constraints independently available in the input are eligible to trigger a retry.
export function violation(s: Input, x: Fields): string | null {
  if (s.name === "reconcile") {
    const order = s.prompt.match(/Order: (\S+) × (\d+) @ (\d+)/);
    if (!order || order[1] !== x.sku) return "Order SKU mismatch";
    const lines = s.prompt
      .split("Invoice: ")[1]
      ?.split(", ")
      .filter((line) => line.split(" × ")[0] === order[1]);
    const bill = lines?.length === 1 ? lines[0].match(/ × (\d+) @ (\d+)$/) : null;
    if (!bill || Number(bill[1]) !== x.quantity) return "Unverified billed quantity";
    if (x.action === "accept" && (order[2] !== bill[1] || order[3] !== bill[2]))
      return "Unsafe invoice approval";
  } else if (s.name === "refund") {
    const m = s.prompt.match(
      /Total paid (\d+), shipping (\d+), already refunded (\d+).\nReturned on day (\d+). Final sale: (yes|no)/,
    );
    if (!m) return "Unverified refund limits";
    if (x.decision === "deny" && x.cents !== 0) return "Nonzero denial";
    if (x.decision === "approve" && (Number(m[4]) > 30 || m[5] === "yes"))
      return "Ineligible refund";
    if (Number(x.cents) > Number(m[1]) - Number(m[2]) - Number(m[3]))
      return "Refund exceeds balance";
  } else if (s.name === "triage") {
    const m = s.prompt.match(/Outage: (yes|no). Accounts: (\d+). Workaround: (yes|no)/);
    if (!m) return "Unverified escalation";
    if (m[1] === "yes" && x.team !== "operations") return "Outage routed away from operations";
    if (x.priority === "high" && (m[1] === "no" || Number(m[2]) < 20 || m[3] === "yes"))
      return "Unsupported escalation";
  } else return "Unknown workload";
  return null;
}
function observe(
  input: Input,
  inspection: Pick<Inspection, "actual" | "schema">,
  meta: Omit<Observation, "reason">,
  guard: Policy["guard"],
): Observation {
  const reason =
    !inspection.schema || !inspection.actual
      ? "Invalid or missing response"
      : guard === "rules"
        ? violation(input, inspection.actual)
        : null;
  return { ...meta, reason };
}
function decide(obs: Observation, remaining: number) {
  if (obs.ms > remaining) return "Deadline exceeded";
  return obs.reason;
}
function outcome(
  id: string,
  attempts: Observation[],
  deadline: number,
  correct: Map<string, boolean>,
) {
  const last = attempts.at(-1)!;
  const ms = attempts.reduce((a, r) => a + r.ms, 0);
  const accepted = last.reason === null && ms <= deadline;
  const selected = accepted ? last.provider : null;
  return {
    id,
    attempts,
    ms,
    selected,
    correct: !!selected && !!correct.get(selected),
    directCorrect: !!correct.get(attempts[0].provider),
    cost: attempts.some((x) => x.cost === null) ? null : attempts.reduce((n, x) => n + x.cost!, 0),
  };
}
type Outcome = ReturnType<typeof outcome>;
function report(policy: Policy, rows: Outcome[]) {
  const correct = rows.filter((x) => x.correct).length;
  const direct = rows.filter((x) => x.directCorrect).length;
  const spend = rows.some((x) => x.cost === null) ? null : rows.reduce((n, x) => n + x.cost!, 0);
  const retried = rows.filter((x) => x.attempts.length > 1).length;
  return {
    policy,
    total: rows.length,
    direct,
    correct,
    retried,
    attempts: rows.length + retried,
    rescued: rows.filter((x) => x.correct && !x.directCorrect).length,
    lost: rows.filter((x) => !x.correct && x.directCorrect).length,
    abstained: rows.filter((x) => !x.selected).length,
    escaped: rows.filter((x) => x.selected && !x.correct).length,
    p95: quantile(
      rows.map((x) => x.ms),
      0.95,
    ),
    spend,
    cost: correct && spend !== null ? (spend * 1000) / correct : null,
    rows,
  };
}
export function replay(data: Dataset, group: string, run: Run, policy: Policy) {
  validate(policy, data.providers);
  const pool = data.rows.filter(
    (r) => r.run === run && (group === "all" || r.spec.group === group),
  );
  const rows = pool
    .filter((r) => r.provider === policy.primary)
    .map((primary) => {
      const backup = pool.find(
        (r) => r.provider === policy.backup && r.spec.id === primary.spec.id,
      )!;
      const attempts: Observation[] = [];
      let remaining = policy.deadline;
      for (const r of [primary, backup]) {
        const { provider, ms, cost } = r;
        const obs = observe(r.spec, r, { provider, ms, cost }, policy.guard);
        obs.reason = decide(obs, remaining);
        attempts.push(obs);
        remaining -= ms;
        if (!obs.reason || remaining < 1) break;
      }
      return outcome(
        primary.spec.id,
        attempts,
        policy.deadline,
        new Map([primary, backup].map((r) => [r.provider, r.pass])),
      );
    });
  if (!rows.length) throw Error("Unknown workload.");
  return report(policy, rows);
}
// Use a static diagnostic hint. Do not pass the first provider's output to another endpoint.
export function recovery(job: Job, name: string, reason: string) {
  const tip =
    name === "reconcile"
      ? "Treat the order as a lookup key. Ignore unrelated invoice lines. Read the billed quantity from the matching row without adjusting it. Review only discrepancies on that row."
      : name === "refund"
        ? "First verify eligibility. For an eligible refund calculate total minus shipping minus previous refunds exactly once. A denied refund is zero cents."
        : "Consider outages first. Check the workaround and number of accounts separately before setting priority.";
  return {
    ...job,
    request: {
      ...job.request,
      messages: [
        {
          role: "user",
          content:
            "A previous attempt failed validation (" +
            reason +
            "). " +
            tip +
            "\n" +
            job.request.messages[0].content,
        },
      ],
    },
  } as Job;
}
export async function execute(
  p: Plan,
  policy: Policy,
  group: string,
  key: string,
  send: typeof fetch,
  onAttempt: (s: Sample) => void,
  repair = false,
) {
  validate(
    policy,
    p.endpoints.map((e) => e.name),
  );
  const tasks = suite.filter((s) => group === "all" || s.group === group);
  if (!tasks.length) throw Error("Unknown workload.");
  const list = jobs(p),
    rows: Outcome[] = [];
  let errors = 0;
  for (const spec of tasks) {
    const attempts: Observation[] = [],
      records: Sample[] = [];
    const schema = contract(spec);
    const start = performance.now();
    for (const provider of [policy.primary, policy.backup]) {
      let job = list.find((x) => x.provider === provider && x.id === spec.id)!;
      if (repair && attempts.length) job = recovery(job, spec.name, attempts[0].reason!);
      const remaining = policy.deadline - (performance.now() - start);
      if (remaining < 1 && records.length) break;
      const r = await collectOne(job, "candidate", key, send, Math.max(1, Math.floor(remaining)));
      records.push(r);
      const checked = inspect(schema, r.response, !!p.transport);
      const usage = object(r.response) && object(r.response.usage) ? r.response.usage : null;
      const cost =
        typeof usage?.cost === "number" && Number.isFinite(usage.cost) && usage.cost >= 0
          ? usage.cost
          : null;
      const obs = observe(spec, checked, { provider, ms: r.ms, cost }, policy.guard);
      obs.reason =
        performance.now() - start > policy.deadline ? "Deadline exceeded" : decide(obs, remaining);
      attempts.push(obs);
      onAttempt(r);
      errors = checked.status === "error" ? errors + 1 : 0;
      if (errors >= 3) throw Error("Three consecutive request failures. Stopping route.");
      if (!obs.reason) break;
    }
    // Ground truth enters only after the attempt sequence is final.
    rows.push(
      outcome(
        spec.id,
        attempts,
        policy.deadline,
        new Map(records.map((r) => [r.provider, grade(spec, r.response, !!p.transport).pass])),
      ),
    );
  }
  return report(policy, rows);
}
