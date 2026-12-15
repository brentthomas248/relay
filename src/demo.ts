import { suite, runs, version, type Spec } from "./cases.ts";
import type { Capture, Sample } from "./engine.ts";

// Fault schedule is the test stimulus. The scorer never sees it.
const profiles = [
  {
    name: "Cobalt",
    ms: 480,
    price: 0.62,
    base: [21],
    errors: [],
    missing: [21],
    drift: [0, 1, 2, 3, 4, 5, 6, 7],
  },
  {
    name: "Juniper",
    ms: 690,
    price: 1.08,
    base: [14, 29, 40],
    errors: [],
    missing: [29],
    drift: [14],
  },
  { name: "Ember", ms: 1190, price: 1.39, base: [39], errors: [], missing: [], drift: [] },
  {
    name: "Vesper",
    ms: 355,
    price: 1.67,
    base: [10, 46],
    errors: [46],
    missing: [10],
    drift: [36],
  },
];
function rng(seed: number) {
  let n = seed >>> 0;
  return () => {
    n = (1664525 * n + 1013904223) >>> 0;
    return n / 4294967296;
  };
}
function changed(s: Spec) {
  const x = { ...s.expected };
  if (s.name === "reconcile") {
    const a = String(x.sku);
    x.sku = a.slice(0, -2) + a.at(-1) + a.at(-2);
  }
  if (s.name === "refund") x.cents = Number(x.cents) + 175;
  if (s.name === "triage") x.priority = x.priority === "high" ? "normal" : "high";
  return x;
}
export function demo(seed = 73): Capture {
  const random = rng(seed),
    model = "atlas-8b-demo",
    records: Sample[] = [];
  for (const run of runs)
    for (const p of profiles)
      for (const [i, s] of suite.entries()) {
        const base = run === "baseline";
        const error = p.errors.includes(i) && (!base || p.base.includes(i));
        const invalid = p.missing.includes(i) && (!base || p.base.includes(i));
        const drift = (base ? p.base : p.drift).includes(i);
        const args = drift ? changed(s) : { ...s.expected };
        if (invalid) delete args[Object.keys(args)[0]];
        const input = 120 + ((i * 7) % 55),
          output = 34 + Math.floor(random() * 16);
        const firstMs = Math.round(p.ms * (0.26 + random() * 0.23));
        const ms = firstMs + Math.round(p.ms * (0.57 + random() * 0.32));
        const usage = {
          prompt_tokens: input,
          completion_tokens: output,
          total_tokens: input + output,
          cost: Number((((input + 3 * output) * p.price) / 1e6).toFixed(8)),
        };
        const fn = { name: s.name, arguments: JSON.stringify(args) };
        const message = {
          role: "assistant",
          content: null,
          tool_calls: [{ id: "call_" + i, type: "function", function: fn }],
        };
        const key = { run, provider: p.name, id: s.id };
        records.push(
          error
            ? { ...key, ms: 2000, response: { error: { code: 503 }, usage: { cost: 0 } } }
            : {
                ...key,
                ms,
                firstMs,
                response: {
                  model,
                  provider: p.name,
                  usage,
                  choices: [{ index: 0, message, finish_reason: "tool_calls" }],
                },
              },
        );
      }
  return { version, origin: "synthetic", model, providers: profiles.map((p) => p.name), records };
}
