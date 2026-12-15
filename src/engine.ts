import { runs, suite, version, type Spec, type Run, type Fields } from "./cases.ts";

type Dict = Record<string, unknown>;
export const object = (v: unknown): v is Dict => !!v && typeof v === "object" && !Array.isArray(v);
function valid(b: unknown, reason: string): asserts b {
  if (!b) throw new Error(reason);
}
const num = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;
const single = (x: unknown) => (Array.isArray(x) && x.length === 1 && object(x[0]) ? x[0] : null);
export const labels = {
  pass: "Correct",
  wrong: "Wrong value",
  schema: "Invalid call",
  error: "Request error",
};
export type Status = keyof typeof labels;
export type Grade = {
  status: Status;
  schema: boolean;
  pass: boolean;
  reason: string;
  actual: Fields | null;
  diff: string[];
};
// The request schema contains types and enums only. Runtime routing never sees answer values.
export type Contract = {
  name: string;
  fields: Record<string, "integer" | "string">;
  allowed: Spec["allowed"];
};
export function contract(s: Spec): Contract {
  return {
    name: s.name,
    fields: Object.fromEntries(
      Object.entries(s.expected).map(([k, v]) => [
        k,
        typeof v === "number" ? ("integer" as const) : ("string" as const),
      ]),
    ),
    allowed: s.allowed,
  };
}
export type Inspection = Pick<Grade, "schema" | "actual" | "reason"> & {
  status: "valid" | "schema" | "error";
};
export function inspect(s: Contract, body: unknown, structured = false): Inspection {
  const bad = (reason: string, status: "schema" | "error" = "schema"): Inspection => ({
    status,
    schema: false,
    reason,
    actual: null,
  });
  if (!object(body) || body.error) return bad("Provider returned an error.", "error");
  const choice = single(body.choices);
  if (!choice) return bad("Expected one completion choice.");
  let args: unknown;
  if (structured) {
    if (
      choice.finish_reason !== "stop" ||
      !object(choice.message) ||
      choice.message.tool_calls ||
      choice.message.refusal
    )
      return bad("Expected a complete JSON response.");
    args = choice.message.content;
  } else {
    if (choice.finish_reason !== "tool_calls") return bad("Expected a complete tool call.");
    const call = single(object(choice.message) && choice.message.tool_calls);
    if (!call || call.type !== "function" || !object(call.function))
      return bad("Expected exactly one function call.");
    const fn = call.function;
    if (fn.name !== s.name) return bad("Wrong tool. Expected " + s.name + ".");
    args = fn.arguments;
  }
  if (typeof args !== "string") return bad("Expected a JSON argument string.");
  let raw: unknown;
  try {
    raw = JSON.parse(args);
  } catch {
    return bad("Arguments are malformed JSON.");
  }
  if (!object(raw)) return bad("Arguments must be an object.");
  const keys = Object.keys(s.fields);
  if (Object.keys(raw).some((k) => !keys.includes(k))) return bad("Unexpected argument.");
  const actual: Fields = {};
  for (const k of keys) {
    if (!Object.hasOwn(raw, k)) return bad("Missing " + k + ".");
    const v = raw[k];
    if (s.fields[k] === "integer") {
      if (!num(v) || !Number.isSafeInteger(v)) return bad(k + " must be a nonnegative integer.");
      actual[k] = v;
    } else {
      if (typeof v !== "string" || (s.allowed[k] && !s.allowed[k].includes(v)))
        return bad("Invalid " + k + ".");
      actual[k] = v;
    }
  }
  return { status: "valid", schema: true, actual, reason: "Valid structure." };
}
export function grade(s: Spec, body: unknown, structured = false): Grade {
  const result = inspect(contract(s), body, structured);
  if (result.status !== "valid") return { ...result, status: result.status, pass: false, diff: [] };
  const actual = result.actual!;
  const keys = Object.keys(s.expected);
  const diff = keys.filter((k) => s.expected[k] !== actual[k]);
  return {
    status: diff.length ? "wrong" : "pass",
    schema: true,
    pass: !diff.length,
    actual,
    diff,
    reason: diff.length
      ? "Valid structure, incorrect " + diff.join(", ") + "."
      : "Every field matches the reference.",
  };
}

export interface Sample {
  run: Run;
  provider: string;
  id: string;
  ms: number;
  response: unknown;
  error?: string;
  firstMs?: number;
}
export interface Capture {
  version: string;
  model: string;
  origin: "synthetic" | "recorded";
  providers: string[];
  format?: "structured";
  records: Sample[];
}
export type Row = Grade & {
  spec: Spec;
  run: Run;
  provider: string;
  ms: number;
  cost: number | null;
  rate: number | null;
  response: unknown;
  firstMs: number | null;
};
export type Dataset = {
  structured: boolean;
  model: string;
  providers: string[];
  origin: string;
  rows: Row[];
};
const safeLabel = (s: unknown): s is string =>
  typeof s === "string" && /^[a-zA-Z0-9][a-zA-Z0-9. /_:+-]{0,79}$/.test(s) && s === s.trim();
const byId = new Map(suite.map((s) => [s.id, s]));
export function parse(v: unknown): Dataset {
  valid(object(v) && v.version === version, "Expected a relay.v1 capture.");
  const { providers, records, model, origin } = v;
  valid(v.format === undefined || v.format === "structured", "Unknown response format.");
  const structured = v.format === "structured";
  if (object(v.plan))
    valid((v.plan.transport === "loopback") === structured, "Response contract mismatch.");
  valid(origin === "synthetic" || origin === "recorded", "Specify synthetic or recorded data.");
  valid(safeLabel(model), "Invalid model ID.");
  valid(
    Array.isArray(providers) &&
      providers.length >= 2 &&
      providers.length <= 8 &&
      providers.every(safeLabel) &&
      new Set(providers.map((p) => p.toLowerCase())).size === providers.length,
    "Use 2 to 8 unique providers.",
  );
  valid(
    Array.isArray(records) && records.length === providers.length * suite.length * 2,
    "Incomplete pairs. Include every provider and case in both runs.",
  );
  const seen = new Set<string>();
  const rows: Row[] = records.map((row: unknown, i) => {
    const line = "Record " + (i + 1) + ". ";
    valid(object(row), line + "Invalid record.");
    const { id, run, provider, ms, response, firstMs, error } = row;
    valid(
      typeof id === "string" &&
        typeof provider === "string" &&
        providers.includes(provider) &&
        (run === "baseline" || run === "candidate"),
      line + "Unknown provider, run or case.",
    );
    const spec = byId.get(id),
      key = JSON.stringify([run, provider, id]);
    valid(spec && !seen.has(key), line + "Unknown or duplicate case.");
    seen.add(key);
    valid(num(ms) && ms > 0 && ms <= 3600000, line + "Invalid duration.");
    valid(
      firstMs === undefined || (num(firstMs) && firstMs < ms),
      line + "Invalid first token timing.",
    );
    let result: Grade;
    if (error !== undefined) {
      valid(
        typeof error === "string" &&
          ["timeout", "network", "http", "malformed"].includes(error) &&
          response === null,
        line + "Transport failures must have a null response.",
      );
      result = { ...grade(spec, null), reason: "Request failed (" + error + ")." };
    } else {
      valid(object(response), line + "Missing response or explicit error.");
      if (!response.error) {
        valid(response.provider === provider, line + "Provider mismatch. Check for fallback.");
        valid(response.model === model, line + "Model mismatch. Use a pinned model ID.");
      }
      result = grade(spec, response, structured);
    }
    const usage = object(response) && object(response.usage) ? response.usage : {};
    valid(
      usage.cost === undefined || usage.cost === null || (num(usage.cost) && usage.cost <= 10000),
      line + "Invalid cost.",
    );
    const cost = num(usage.cost) ? usage.cost : null;
    const tok = usage.completion_tokens;
    const rate =
      num(firstMs) && num(tok) && Number.isSafeInteger(tok) && tok > 1 && result.status !== "error"
        ? ((tok - 1) * 1000) / (ms - firstMs)
        : null;
    return { ...result, run, provider, spec, ms, cost, rate, response, firstMs: firstMs ?? null };
  });
  const order = new Map(suite.map((s, i) => [s.id, i]));
  rows.sort((a, b) => order.get(a.spec.id)! - order.get(b.spec.id)!);
  return { model, providers, origin, rows, structured };
}

export function exactP(losses: number, wins: number): number {
  const n = losses + wins;
  let term = 2 ** -n,
    sum = term;
  for (let k = 1; k <= Math.min(losses, wins); k++) {
    term *= (n + 1 - k) / k;
    sum += term;
  }
  return Math.min(1, 2 * sum);
}
export function quantile(values: number[], p: number) {
  if (!values.length) return null;
  return values.slice().sort((a, b) => a - b)[Math.ceil(values.length * p) - 1];
}
function wilson(k: number, n: number): [number, number] {
  const z = 1.959964,
    a = k / n,
    b = 1 + (z * z) / n,
    mid = (a + (z * z) / (2 * n)) / b;
  const w = (z * Math.sqrt((a * (1 - a)) / n + (z * z) / (4 * n * n))) / b;
  return [Math.max(0, mid - w) * 100, Math.min(1, mid + w) * 100];
}

export function summarize(d: Dataset, group: string, run: Run) {
  return d.providers.map((provider) => {
    const part = d.rows.filter(
      (r) => r.provider === provider && (group === "all" || r.spec.group === group),
    );
    const rows = part.filter((r) => r.run === run),
      base = part.filter((r) => r.run === runs[0]),
      next = part.filter((r) => r.run === runs[1]);
    const n = rows.length;
    valid(n > 0, "Unknown workload.");
    const wins = next.filter((r, i) => r.pass && !base[i].pass).length;
    const losses = next.filter((r, i) => !r.pass && base[i].pass).length;
    const success = rows.filter((r) => r.pass).length,
      formed = rows.filter((r) => r.schema).length;
    const rates = rows.flatMap((r) => (r.rate === null ? [] : [r.rate]));
    const spend = rows.some((r) => r.cost === null) ? null : rows.reduce((a, b) => a + b.cost!, 0);
    return {
      provider,
      rows,
      n,
      success,
      formed,
      pass: (100 * success) / n,
      schema: (100 * formed) / n,
      interval: wilson(success, n),
      availability: (100 * rows.filter((r) => r.status !== "error").length) / n,
      p95: quantile(
        rows.map((r) => r.ms),
        0.95,
      )!,
      p50: quantile(
        rows.map((r) => r.ms),
        0.5,
      )!,
      speed: quantile(rates, 0.5),
      timed: rates.length,
      spend,
      cost: success && spend !== null ? (spend * 1000) / success : null,
      delta: ((wins - losses) * 100) / n,
      wins,
      losses,
      p: exactP(losses, wins),
    };
  });
}
export type Summary = ReturnType<typeof summarize>[number];
export type Goal = "cost" | "latency";
export type Gate = "pass" | "schema";
export function choose(stats: Summary[], floor: number, limit: number, goal: Goal, gate: Gate) {
  return stats
    .filter(
      (r) =>
        r[gate] >= floor && r.p95 <= limit && r.success > 0 && (goal !== "cost" || r.cost !== null),
    )
    .sort(
      (a, b) =>
        (goal === "cost" ? a.cost! - b.cost! : a.p95 - b.p95) ||
        b.pass - a.pass ||
        a.provider.localeCompare(b.provider),
    );
}
