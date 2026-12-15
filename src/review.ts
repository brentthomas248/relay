import { results } from "./holdout-view.ts";
import { summarizeHoldout } from "./holdout-score.ts";
import type { preflight } from "./preflight.ts";

type Report = ReturnType<typeof preflight>;
declare const __CATALOG__: [Report, Report];
declare const __HOSTED__: {
  summary: {provider:string; stream:boolean; correct:number; n:number; meanFirstMs:number|null; meanMs:number}[];
  observedCost:number;
};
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
        <div class="eyebrow">03 &nbsp; OpenRouter &nbsp; / &nbsp; 24 hosted calls</div>
        <h2>A fallback fixed the invoice</h2>
        <p>I held the 32B test when the ${endpoint.name} route changed from status ${previous.status} to ${endpoint.status}. For Qwen3 30B, two FP8 routes passed preflight.</p>
        <p>Switching from Nebius to SiliconFlow corrected a billed quantity. Both routes misdirected the same two payment tickets.</p>
        <button class="inline" data-do="hosted">Compare hosted calls →</button>
        <button class="inline" data-do="catalog">Inspect the 32B hold →</button>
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

export function hostedView() {
  const {summary, observedCost} = __HOSTED__;
  return `<p>Qwen3 30B A3B Instruct 2507 · FP8 · December 15, 2026. Six fictional tasks, two routes and two response modes. Each call pinned one route with gateway fallback disabled.</p>
    <div class="scroll"><table class="loss"><thead><tr><th>Route</th><th>Mode</th><th>Correct</th><th>First output</th><th>Total</th></tr></thead>
    <tbody>${summary.map(s => `<tr><td>${s.provider}</td><td>${s.stream ? "Stream":"Standard"}</td><td>${s.correct}/${s.n}</td><td>${s.meanFirstMs === null ? "—" : s.meanFirstMs+" ms"}</td><td>${s.meanMs} ms</td></tr>`).join("")}</tbody></table></div>
    <p>Mean client times. First output excludes heartbeats and empty markers. The 24 calls reported $${observedCost.toFixed(7)} in total. Setup calls excluded. This sample is too small to rank providers.</p>
    <h3>REC-05 · A useful retry</h3>
    <p>The order listed three units and the invoice billed two. The guard caught a quantity mismatch on Nebius. Replaying SiliconFlow as backup returned the correct decision in both modes.</p>
    <h3>TRI-01 and TRI-05 · A missed rule</h3>
    <p>Both routes got the team wrong on two payment issues without outages. The guard accepted the first answer, so the retry never ran. I would require billing for these tickets before testing again.</p>
    <h3>One streaming edge case</h3>
    <p>A usage trailer repeated the terminal choice. Relay accepts the repeated marker only with accounting and no new output. The regression test rejects late content.</p>`;
}
