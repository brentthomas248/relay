import { labels, summarize, type Dataset, type Row } from "./engine.ts";

// Use the small, validated grade. Raw envelopes may include unrelated content.
export function handoff(data: Dataset, selected: Row): string {
  const { provider, spec } = selected;
  const before = summarize(data, spec.group, "baseline").find((s) => s.provider === provider)!;
  const after = summarize(data, spec.group, "candidate").find((s) => s.provider === provider)!;
  const i = after.rows.findIndex((r) => r.spec.id === spec.id);
  const lost = after.rows.filter((r, k) => !r.pass && before.rows[k].pass);
  const lines = (r: Row) => [
    labels[r.status] + " · " + r.reason,
    "Elapsed time in ms  " + Math.round(r.ms),
    "Validated arguments  " + (r.actual ? JSON.stringify(r.actual) : "unavailable"),
  ];
  return [
    "RELAY   /   " +
      (data.origin === "synthetic"
        ? "SYNTHETIC EXAMPLE · FICTIONAL PROVIDER"
        : "IMPORTED CAPTURE · VERIFY PROVENANCE"),
    [data.model, provider, spec.group, spec.id].join("   /   "),
    "",
    "WORKLOAD IMPACT",
    "Correct tasks    " +
      before.success +
      "/" +
      before.n +
      " baseline   →   " +
      after.success +
      "/" +
      after.n +
      " candidate",
    "Schema checks    " +
      before.formed +
      "/" +
      before.n +
      " baseline   →   " +
      after.formed +
      "/" +
      after.n +
      " candidate",
    "New failures     " + (lost.map((r) => r.spec.id).join(", ") || "none"),
    "New passes       " + after.wins,
    "",
    "CASE INPUT",
    spec.prompt,
    "",
    "REFERENCE",
    spec.name + " " + JSON.stringify(spec.expected),
    "",
    "BASELINE",
    ...lines(before.rows[i]),
    "",
    "CANDIDATE",
    ...lines(after.rows[i]),
    "",
    "REPRODUCTION",
    "In Relay 2 import the paired capture, select " +
      spec.group +
      " and open " +
      provider +
      " / " +
      spec.id +
      ".",
    "Compare the same case under Baseline and Candidate. Inspect each returned field.",
    data.origin === "synthetic"
      ? "For the bundled fixture use Restore synthetic demo. The failures are injected."
      : "Verify model and serving provider before attributing the result. Repeat on fresh inputs.",
    "This comparison shows symptoms. It does not establish the underlying cause.",
    "",
  ].join("\n");
}
