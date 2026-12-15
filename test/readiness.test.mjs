import test from "node:test";
import assert from "node:assert/strict";
import { inventory, measure, remaining, replayPair } from "../src/readiness.ts";
import { suite } from "../src/cases.ts";

const task = suite[0];
const probe = { provider: "A", task, local: false, stream: true };
const fn = { name: task.name, arguments: JSON.stringify(task.expected) };
const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, cost: 0.0001 };
const choice = {
  finish_reason: "tool_calls",
  message: { tool_calls: [{ type: "function", function: fn }] },
};
const plain = { provider: "A", usage, choices: [choice] };
const event = (delta, finish_reason = null) => ({ choices: [{ index: 0, delta, finish_reason }] });
const frames = [
  { provider: "A", ...event({ role: "assistant", reasoning: "💭" }) },
  event({
    tool_calls: [
      {
        index: 0,
        type: "function",
        function: { name: fn.name, arguments: fn.arguments.slice(0, 8) },
      },
    ],
  }),
  event({ tool_calls: [{ index: 0, function: { arguments: fn.arguments.slice(8) } }] }),
  event({}, "tool_calls"),
  { choices: [], usage },
];
function sse(parts = frames, done = true) {
  const wire =
    ": heartbeat\r\n\r\n" +
    parts.map((p) => "data: " + JSON.stringify(p) + "\r\n\r\n").join("") +
    (done ? "data: [DONE]\n\n" : "");
  const bytes = new TextEncoder().encode(wire);
  return new Response(
    new ReadableStream({
      start(c) {
        for (const byte of bytes) c.enqueue(Uint8Array.of(byte));
        c.close();
      },
    }),
    { headers: { "content-type": "text/event-stream; charset=utf-8" } },
  );
}
test("counts the first output fragment, joins split arguments and reads a usage-only frame", async () => {
  let t = 0;
  const row = await measure(sse(), probe, () => (t += 25));
  assert.equal(row.status, "pass");
  assert.equal(row.firstMs, 25);
  assert.equal(row.ms, 50);
  assert.equal(row.cost, usage.cost);
  assert.equal(row.output, 5);
  assert.equal(row.blocked, false);
});
test("non-streaming accounting does not invent a first-token latency", async () => {
  const row = await measure(Response.json(plain), { ...probe, stream: false }, () => 250);
  assert.equal(row.firstMs, null);
  assert.equal(row.status, "pass");
  assert.equal(row.endToEndTokensPerSecond, 20);
});
test("does not accept an EOF after an apparently complete tool call", async () => {
  await assert.rejects(
    measure(sse(frames, false), probe, () => 1),
    /before/,
  );
});
test("does not ignore in-band errors even after output starts", async () => {
  await assert.rejects(
    measure(sse([...frames.slice(0, 2), { error: { message: "private" } }]), probe, () => 1),
    /Invalid completion/,
  );
});
test("rejects missing final accounting", async () => {
  await assert.rejects(
    measure(sse(frames.slice(0, -1)), probe, () => 1),
    /token accounting/,
  );
});
test("detects a provider change mid-stream", async () => {
  await assert.rejects(
    measure(sse([...frames, { provider: "B", choices: [] }]), probe, () => 1),
    /mismatch/,
  );
});
for (const [label, change, reason] of [
  ["unattributed", { provider: null }, /attribution/],
  ["inconsistent", { usage: { ...usage, total_tokens: 9 } }, /accounting/],
  ["unpriced", { usage: { ...usage, cost: null } }, /cost/],
]) {
  test("stops on " + label + " hosted response", async () => {
    await assert.rejects(
      measure(Response.json({ ...plain, ...change }), { ...probe, stream: false }, () => 1),
      reason,
    );
  });
}
test("the key must carry a fixed positive remaining allowance within the lifetime cap", () => {
  const key = { limit: 5, limit_reset: null, limit_remaining: 4 };
  assert.equal(remaining(key), 4);
  for (const change of [
    { limit: null },
    { limit: 6 },
    { limit_reset: "daily" },
    { limit_remaining: 0 },
    { limit_remaining: 6 },
    { limit_remaining: null },
  ])
    assert.throws(() => remaining({ ...key, ...change }));
});
test("separates an unreported datacenter from a missing price", () => {
  const row = {
    id: "m",
    context_length: 1024,
    max_completion_tokens: 32,
    supported_parameters: ["tools"],
    pricing: { prompt: "0", completion: "0.01" },
  };
  assert.deepEqual(inventory({ data: [row] }, "m").missing, ["datacenters"]);
  assert.deepEqual(
    inventory({ data: [{ ...row, datacenters: ["us"], pricing: {} }] }, "m").missing,
    ["pricing"],
  );
  assert.throws(() => inventory({ data: [row, row] }, "m"), /ambiguous/);
});
const a = {
  id: "task",
  provider: "A",
  stream: true,
  blocked: true,
  cost: 1,
  ms: 600,
  status: "wrong",
};
const b = { ...a, provider: "B", blocked: false, status: "pass", cost: 2 };
test("replay charges both attempts and withholds a late backup", () => {
  const r = replayPair(a, b, 1100);
  assert.equal(r.cost, 3);
  assert.equal(r.outcome, "held");
  assert.equal(replayPair(a, b).selected, "B");
});
test("replay cannot use the answer key to correct an accepted error", () => {
  const r = replayPair({ ...a, blocked: false }, b);
  assert.equal(r.outcome, "wrong");
  assert.equal(r.retry, false);
  assert.equal(r.cost, 1);
});
test("replay never pairs a stream with a non-stream", () => {
  assert.throws(() => replayPair(a, { ...b, stream: false }), /pair/);
});

import { readFileSync } from "node:fs";
const sample = (name) =>
  JSON.parse(readFileSync(new URL("../examples/readiness/" + name + ".json", import.meta.url)));
test("recorded local calls pair by task, mode and engine, reproducing every routing decision", () => {
  const { rows, replay, summary } = sample("local");
  assert.equal(rows.length, 192);
  assert.equal(replay.length, 96);
  const matching = (id, provider, stream) =>
    rows.find((r) => r.id === id && r.stream === stream && r.provider === provider);
  for (const { id } of suite) {
    for (const provider of ["Ollama", "llama.cpp"]) {
      const a = matching(id, provider, true);
      const b = matching(id, provider, false);
      assert.ok(a.firstMs > 0 && a.firstMs <= a.ms && b.firstMs === null);
      for (const field of ["input", "output", "status"]) assert.equal(a[field], b[field]);
    }
    for (const stream of [true, false]) {
      const actual = replayPair(matching(id, "Ollama", stream), matching(id, "llama.cpp", stream));
      assert.deepEqual(
        actual,
        replay.find((r) => r.id === id && r.stream === stream),
      );
    }
  }
  for (const s of summary) {
    const group = rows.filter((r) => r.provider === s.provider && r.stream === s.stream);
    assert.equal(group.length, 48);
    assert.equal(group.filter((r) => r.status === "pass").length, s.correct);
    assert.equal(Math.round(group.reduce((sum, r) => sum + r.ms, 0) / 48), s.meanMs);
  }
  for (const stream of [true, false]) {
    const group = replay.filter((r) => r.stream === stream);
    assert.deepEqual(
      ["pass", "wrong", "held"].map((o) => group.filter((r) => r.outcome === o).length),
      [22, 6, 20],
    );
    assert.deepEqual(
      ["pass", "wrong", "held"].map((o) => group.filter((r) => r.retry && r.outcome === o).length),
      [1, 1, 20],
    );
  }
});
test("saved catalog report stopped before hosted inference", () => {
  const { rows, catalog } = sample("catalog");
  assert.equal(rows.length, 0);
  assert.equal(catalog.ok, false);
  assert.equal(catalog.endpoints[1].status, -2);
  assert.equal(catalog.endpoints[1].namedFunction, true);
});
test("gateway can repeat the terminal choice on a usage-only trailer", async () => {
  const trailer = { ...event({ content: "", role: "assistant" }, "tool_calls"), usage };
  const row = await measure(sse([...frames.slice(0, -1), trailer]), probe, () => 1);
  assert.equal(row.status, "pass");
  assert.equal(row.output, 5);
});
test("rejects added output after a terminal choice even with usage", async () => {
  const trailer = { ...event({ content: "extra", role: "assistant" }, "tool_calls"), usage };
  await assert.rejects(
    measure(sse([...frames.slice(0, -1), trailer]), probe, () => 1),
    /Unexpected/,
  );
});
test("hosted replay reproduces the invoice recovery and two ticket misses in each mode", () => {
  const { summary, rows, replay, observedCost } = sample("hosted");
  assert.equal(rows.length, 24);
  assert.equal(replay.length, 12);
  assert.equal(
    rows.reduce((n, r) => n + r.cost, 0),
    observedCost,
  );
  assert.equal(observedCost, 0.0006991);
  for (const s of summary) {
    const group = rows.filter((r) => r.provider === s.provider && r.stream === s.stream);
    assert.equal(group.length, 6);
    assert.equal(group.filter((r) => r.status === "pass").length, s.correct);
    assert.equal(
      group.reduce((n, r) => n + r.cost, 0),
      s.cost,
    );
    for (const [field, mean] of [
      ["ms", s.meanMs],
      ["firstMs", s.meanFirstMs],
      ["endToEndTokensPerSecond", s.meanEndToEndTPS],
    ]) {
      if (mean !== null)
        assert.equal(Math.round(group.reduce((n, r) => n + r[field], 0) / 6), mean);
    }
  }
  for (const r of replay) {
    const match = (p) =>
      rows.find((x) => x.provider === p && x.id === r.id && x.stream === r.stream);
    assert.deepEqual(replayPair(match("Nebius"), match("SiliconFlow")), r);
    assert.equal(r.retry, r.id === "REC-05");
    assert.equal(r.outcome, r.id.startsWith("TRI") ? "wrong" : "pass");
    if (r.id.startsWith("TRI"))
      for (const p of ["Nebius", "SiliconFlow"])
        assert.deepEqual(match(p).mismatchedFields, ["team"]);
  }
});
