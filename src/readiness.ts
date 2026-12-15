import { object, grade } from "./engine.ts";
import { type Spec } from "./cases.ts";
import { violation } from "./fallback.ts";

const positive = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n > 0;
const money = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;

export function remaining(key: unknown): number {
  if (
    !object(key) ||
    !money(key.limit) ||
    key.limit > 5 ||
    key.limit_reset !== null ||
    !money(key.limit_remaining) ||
    key.limit_remaining > key.limit ||
    key.limit_remaining < 0.01
  )
    throw Error("Need a dedicated non-resetting key capped at $5 with at least $0.01 left.");
  return key.limit_remaining;
}

// A missing field is a gap in the supplied /models evidence, not proof of a provider failure.
export function inventory(body: unknown, model: string) {
  const entries =
    object(body) && Array.isArray(body.data)
      ? body.data.filter(object).filter((item) => item.id === model)
      : [];
  if (entries.length !== 1) throw Error("Model is absent or ambiguous.");
  const row = entries[0];
  const strings = (v: unknown) =>
    Array.isArray(v) && v.length > 0 && v.every((s) => typeof s === "string" && s.trim());
  const price = (v: unknown) =>
    typeof v === "string" && /^(0|[1-9]\d*)(\.\d+)?(e[+-]?\d+)?$/i.test(v) && money(Number(v));
  const checks = {
    pricing: object(row.pricing) && price(row.pricing.prompt) && price(row.pricing.completion),
    context: positive(row.context_length),
    outputLimit:
      positive(row.max_completion_tokens) ||
      (object(row.top_provider) && positive(row.top_provider.max_completion_tokens)),
    features: strings(row.supported_parameters),
    datacenters: strings(row.datacenters),
  };
  return {
    model,
    checks,
    missing: Object.entries(checks)
      .filter(([, v]) => !v)
      .map(([k]) => k),
  };
}

function decode(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw Error("Malformed JSON payload.");
  }
}

async function* events(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let pending = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw Error("Stream ended before [DONE].");
      pending += decoder.decode(value, { stream: true });
      const frames = pending.split(/\r?\n\r?\n/);
      pending = frames.pop()!;
      for (const frame of frames) {
        const lines = frame.split(/\r?\n/).filter((s) => s.startsWith("data:"));
        if (!lines.length) continue;
        const raw = lines.map((s) => s.slice(5).trimStart()).join("\n");
        if (raw.trim() === "[DONE]") return;
        yield decode(raw);
      }
    }
  } finally {
    await reader.cancel();
  }
}

type Probe = { task: Spec; provider: string; stream: boolean; local: boolean };
export async function measure(response: Response, probe: Probe, elapsed: () => number) {
  const { task, provider, stream, local } = probe;
  if (!response.ok || !response.body) throw Error("HTTP " + response.status);
  let usage: unknown;
  let attributed = false;
  let firstMs: number | null = null;
  let body: unknown;
  const account = (raw: unknown) => {
    if (!object(raw) || raw.error || !Array.isArray(raw.choices))
      throw Error("Invalid completion.");
    if (raw.provider != null && !local) {
      if (raw.provider !== provider) throw Error("Provider mismatch.");
      attributed = true;
    }
    if (raw.usage != null) usage = raw.usage;
    return raw.choices;
  };
  if (!stream) {
    body = decode(await response.text());
    account(body);
  } else {
    if (!response.headers.get("content-type")?.startsWith("text/event-stream"))
      throw Error("Expected an event stream.");
    let name = "",
      args = "",
      content = "",
      type = "",
      finish = "";
    for await (const raw of events(response.body)) {
      const choices = account(raw);
      if (!choices.length) continue; // A final accounting-only frame is valid.
      const c: unknown = choices[0];
      if (
        choices.length !== 1 ||
        !object(c) ||
        (c.index ?? 0) !== 0 ||
        !object(c.delta) ||
        c.error ||
        c.delta.refusal
      )
        throw Error("Unexpected choice in stream.");
      const d = c.delta;
      // A gateway may repeat the finish marker on a final accounting frame.
      if (finish) {
        if (
          object(raw) &&
          object(raw.usage) &&
          c.finish_reason === finish &&
          Object.keys(d).every((k) => k === "role" || k === "content") &&
          (d.content == null || d.content === "")
        )
          continue;
        throw Error("Unexpected output after stream finish.");
      }
      if (typeof d.content === "string" && d.content) {
        firstMs ??= elapsed();
        content += d.content;
      }
      if (d.tool_calls != null) {
        const t: unknown =
          Array.isArray(d.tool_calls) && d.tool_calls.length === 1 && d.tool_calls[0];
        if (local || !object(t) || t.index !== 0 || !object(t.function))
          throw Error("Expected one indexed tool.");
        if (t.type != null && t.type !== "function") throw Error("Invalid tool type.");
        if (t.type === "function") type = t.type;
        const fn = t.function;
        if (typeof fn.name === "string") name += fn.name;
        if (typeof fn.arguments === "string") args += fn.arguments;
        if (name || args) firstMs ??= elapsed();
      }
      if (typeof c.finish_reason === "string") finish = c.finish_reason;
    }
    if (!finish || firstMs === null) throw Error("Incomplete stream.");
    const message = local
      ? { content }
      : { tool_calls: [{ type, function: { name, arguments: args } }] };
    body = { choices: [{ finish_reason: finish, message }] };
  }
  const ms = elapsed();
  if (!local && !attributed) throw Error("Missing provider attribution.");
  if (
    !object(usage) ||
    !positive(usage.prompt_tokens) ||
    !positive(usage.completion_tokens) ||
    usage.total_tokens !== usage.prompt_tokens + usage.completion_tokens
  )
    throw Error("Missing or inconsistent token accounting.");
  const cost = money(usage.cost) ? usage.cost : null;
  if (!local && cost === null) throw Error("Missing cost.");
  const score = grade(task, body, local);
  return {
    id: task.id,
    provider,
    stream,
    ms,
    firstMs,
    input: usage.prompt_tokens,
    output: usage.completion_tokens,
    endToEndTokensPerSecond: Math.round((usage.completion_tokens * 10000) / ms) / 10,
    cost,
    status: score.status,
    mismatchedFields: score.diff,
    blocked: !score.actual || violation(task, score.actual) !== null,
  };
}

type Row = Awaited<ReturnType<typeof measure>>;
export function replayPair(first: Row, second: Row, deadlineMs = 3000) {
  if (
    first.id !== second.id ||
    first.stream !== second.stream ||
    first.provider === second.provider
  )
    throw Error("Invalid replay pair.");
  const retry = first.blocked && first.ms < deadlineMs;
  const ms = first.ms + (retry ? second.ms : 0);
  const last = retry ? second : first;
  const held = last.blocked || ms > deadlineMs;
  return {
    id: first.id,
    stream: first.stream,
    retry,
    ms,
    selected: held ? null : last.provider,
    outcome: held ? "held" : last.status,
    cost:
      first.cost === null || (retry && second.cost === null)
        ? null
        : first.cost + (retry ? second.cost! : 0),
  };
}
