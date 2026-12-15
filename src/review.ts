import { results } from "./holdout-view.ts";
import { summarizeHoldout } from "./holdout-score.ts";
import type { preflight } from "./preflight.ts";

type Report = ReturnType<typeof preflight>;
declare const __CATALOG__: [Report, Report];
const [before, after] = __CATALOG__;
const labels = {
  first: "First answer", guard: "Guard only", same: "Same prompt",
  guided: "Guided retry", rules: "Deterministic",
};
const money = (value: number | string) => "$" + (Number(value) / 100).toFixed(2);

export function review() {
  const stats = summarizeHoldout(results);
  const refund = results.find(r => r.id === "H-REF-01-original")!;
  const rejected = money(refund.direct.actual!.cents);
  const accepted = money(refund.guided!.actual!.cents);
  const expected = money(refund.expected.cents);
  const graph = stats.totals.map(row => {
    const values = [row.correct, row.wrong, row.held];
    return `<div class="comparisonRow"><b>${labels[row.method]}</b>
      <div class="mix" aria-hidden="true">${values.map(n =>
        `<span style="width:${100*n/stats.total}%"></span>`).join("")}</div>
      ${values.map(n => `<span>${n}</span>`).join("")}</div>`;
  }).join("");
  const changed = after.endpoints.findIndex(e => !e.ok);
  const previous = before.endpoints[changed], endpoint = after.endpoints[changed];
  return `
    <div class="reviewTop">
      <div class="reviewBrand">Relay</div>
      <div>Brent Showalter <span> / </span> December 15, 2026</div>
      <button class="border" data-do="bench">Open workbench →</button>
    </div>
    <div class="verdict">
      <div class="eyebrow">Provider evaluation &nbsp; / &nbsp; Release review</div>
      <h1>Should we ship guided retries?</h1>
      <p><strong>Hold the rollout.</strong> Compared with repeating the prompt, a hint recovered ${stats.guidedWins} correct decisions but let ${stats.guidedNewErrors} more errors through. Use deterministic rules for labeled records and send prose to review.</p>
    </div>
    <div class="reviewBody">
      <div class="reviewSection">
        <div class="eyebrow">01 &nbsp; Local experiment</div>
        <h2>What reached the caller</h2>
        <p>I built Relay to test provider routing. I froze the rules, then ran 48 new fictional cases in three formats. Both retry paths shared the first answer and had three seconds each.</p>
        <div class="comparisonRow legend"><b>${stats.total} prompts</b><div></div><span>Correct</span><span>Wrong</span><span>Held</span></div>
        ${graph}
        <p class="reading">Of ${stats.retried} retries, the hint raised exact answers from ${stats.sameExact} to ${stats.guidedExact}. The guard withheld ${stats.guidedWithheld} correct guided answers because it could not parse the changed layouts. The deterministic parser handled both labeled formats and held all 48 prose inputs.</p>
        <button class="inline" data-do="holdout">Inspect all prompts →</button>
      </div>
      <div class="reviewSection incident">
        <div class="eyebrow">02 &nbsp; Failure analysis &nbsp; / &nbsp; H-REF-01</div>
        <h2>A $6 error passed validation</h2>
        <p>From $50.40 paid, subtract $2.40 shipping and an $8.00 prior refund. That leaves ${expected}.</p>
        <div class="refundPath">
          <div>First answer<b>${rejected}</b>Blocked</div>
          <div>Guided retry<b>${accepted}</b>Accepted</div>
          <div>Expected<b>${expected}</b>Exact balance</div>
        </div>
        <p>The amount check caught overpayment but missed underpayment. Compute the exact balance in code and test amounts above and below it.</p>
        <button class="inline" data-do="refund">Trace the refund →</button>
      </div>
      <div class="reviewSection onboard">
        <div class="eyebrow">03 &nbsp; OpenRouter &nbsp; / &nbsp; Public catalog only</div>
        <h2>Pause the hosted test</h2>
        <p>The ${endpoint.name} FP8 route for Qwen3 32B went from status ${previous.status} to ${endpoint.status}. Both snapshots listed named function support. I separated the checks so a status change no longer looks like a missing capability.</p>
        <p><strong>Next check</strong> &nbsp; Require status 0, confirm price and quota, then test one approved tool call. No hosted inference ran.</p>
        <button class="inline" data-do="catalog">Compare catalog snapshots →</button>
      </div>
      <div class="reviewNote">
        <strong>Local evidence</strong> &nbsp; 360 calls on the same Qwen2.5-Coder 7B weights via Ollama and llama.cpp.
        One synthetic holdout with related prompts. Held means no decision returned. No business actions ran.
        <span>Reproduce offline &nbsp; <code>node holdout.mjs report</code></span>
      </div>
    </div>`;
}

export function catalogView() {
  return `<p>December 15, 2026 · Qwen3 32B · Snapshot times in UTC. Relay checks status, parameters, named functions and token prices independently.</p>
    <div class="scroll"><table class="loss"><thead><tr><th>Endpoint</th><th>UTC</th><th>Status</th><th>Named tool</th><th>Result</th></tr></thead>
    <tbody>${[before, after].map(report => report.endpoints.map(e =>
      `<tr><td>${e.name}</td><td>${report.at.slice(11,16)}</td><td>${e.status}</td>
        <td>${e.namedFunction ? "Listed" : "Unverified"}</td><td>${e.ok ? "Pass" : "Hold"}</td></tr>`
    ).join("")).join("")}</tbody></table></div>
    <h3>Reproduction</h3><pre>node cli.mjs preflight examples/openrouter.json --snapshot examples/catalog/after.json</pre>
    <p>Exit 2 blocks the planned ${after.requestsPerRun}-request batch. These snapshots cannot establish an outage, latency or serving quality.</p>
    <h3>Provider follow-up</h3><p>Can you confirm availability for the siliconflow/fp8 route on qwen/qwen3-32b and whether any routing restrictions apply? The catalog still lists named function selection. We paused before inference.</p>
    <p>Recorded prices per million tokens, input / output</p>
    <pre>${after.endpoints.map(e => e.name + "  $" + e.inputUSDPerMillion + " / $" + e.outputUSDPerMillion).join("\n")}</pre>`;
}
