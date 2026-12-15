import { suite, type Run } from "./cases.ts";
import { replay, type Policy } from "./fallback.ts";
import { detect } from "./signals.ts";
import { grade, type Capture, type Dataset, type Sample } from "./engine.ts";

type Experiment = { records: Sample[]; summary: ReturnType<typeof replay> };
declare const __STUDY__: {
  paired: Capture;
  measured: Experiment[];
  history: ReturnType<typeof detect>[];
};
export const study = __STUDY__;
const safe = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
export function findings() {
  const [plain, guided] = study.measured.map((r) => r.summary);
  const bars = [
    ["First attempt", plain.direct, 0, plain.total],
    ["Same prompt", plain.correct, plain.abstained, plain.attempts],
    ["Guided retry", guided.correct, guided.abstained, guided.attempts],
  ] as const;
  return `<div class="finding"><div class="kicker">LOCAL EXPERIMENT &nbsp; / &nbsp; 48 TASKS</div><h2>Can a retry fix the answer?</h2>
 <p>Ollama first, then llama.cpp on the same Qwen weights. A hint recovered ${guided.rescued} answers. ${guided.escaped} errors still slipped through.</p>
 <button class="inline" data-do="evidence">Compare actual retries →</button> <button class="inline" data-do="losses">Cost of mistakes</button></div>
 <div class="breakdown"><div class="barLegend"><i></i>Correct<i></i>Wrong<i></i>Held for review</div>
 ${bars.map(([name, correct, held, calls]) => `<div class="barLine"><b>${name}</b><div class="stack" role="img" aria-label="${correct} correct, ${48 - correct - held} wrong, ${held} held">${[correct, 48 - correct - held, held].map((n) => `<span style="width:${(100 * n) / 48}%">${n || ""}</span>`).join("")}</div><small>${calls} calls</small></div>`).join("")}
 <div class="tiny">Separate measured runs · Fixed 3 s deadline · All workloads</div></div>`;
}
export function evidence(index = 4) {
  const [same, guided] = study.measured;
  const spec = suite[index];
  const show = (s: Experiment, k: number) => {
    const record = s.records.filter((x) => x.id === spec.id)[k];
    if (!record) return "<p>No retry triggered.</p>";
    const g = grade(spec, record.response, true);
    return `<p>${safe(record.provider)} · ${Math.round(record.ms)} ms · ${safe(g.reason)}</p><pre>${safe(JSON.stringify(g.actual, null, 2))}</pre>`;
  };
  const retry = guided.summary.rows[index].attempts[0].reason;
  return `<label>Recorded task<select id="example">${suite.map((s, i) => '<option value="' + i + '" ' + (index === i ? "selected" : "") + ">" + s.id + " · " + (guided.summary.rows[i].correct ? "Correct" : guided.summary.rows[i].selected ? "Wrong" : "Held for review") + "</option>").join("")}</select></label>
 <p>${safe(spec.prompt)}</p><h3>Reference</h3><pre>${safe(JSON.stringify(spec.expected))}</pre>
 <h3>First attempt · guided run</h3>${show(guided, 0)}
 <p>${safe(retry ?? "No rule fired.")}</p>
 <h3>Unchanged prompt · separate run</h3>${show(same, 1)}
 <h3>Guided retry</h3>${show(guided, 1)}<p>A fixed hint names the failed check and restates the task. No answer key or first response is sent to the second engine.</p>`;
}
export function simView(data: Dataset, group: string, run: Run, policy: Policy) {
  const r = replay(data, group, run, policy);
  return `<div class="statsStrip">${Object.entries({
    "First correct": r.direct + "/" + r.total,
    "Routed correct": r.correct + "/" + r.total,
    Retried: r.retried,
    "Wrong accepted": r.escaped,
    "Held for review": r.abstained,
    "p95 time": Math.round(r.p95!) + " ms",
    "$/1k correct": r.cost === null ? "—" : r.cost.toFixed(3),
  })
    .map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`)
    .join("")}</div>
 <div class="footnote">${run === "candidate" ? "Candidate" : "Baseline"} · ${safe(group)} · ${r.attempts} calls. Replays the original prompt with the same input. Times add sequentially, including late arrivals. A late answer is held for review.</div>
 <div class="attempts">${r.rows.map((x, i) => `<button data-do="path" data-i="${i}" class="${x.correct ? (x.attempts.length === 2 ? "rescued" : "") : x.selected ? "escaped" : "held"}" title="${x.id} · ${x.attempts.length} attempts">${x.id}</button>`).join("")}</div>
 <div class="footnote">Select a case to inspect the route. Teal marks a rescue, red an accepted error and amber a held response.</div>`;
}
export function signalsView(data: Dataset, group: string, local: boolean) {
  const rows = local ? study.history : [detect(data)];
  const picks = rows.map((set) => set.filter((row) => group === "all" || row.group === group));
  const latest = picks.at(-1)!;
  return `<div class="sectionhead"><h2>Regression monitor</h2><span class="tag">${local ? "Saved history" : "Paired check"}</span></div>
 <p class="footnote">p95 response time in milliseconds. Highlighted readings crossed at least one limit. Select a reading for details.</p>
 <div class="scroll"><table><thead><tr><th>Endpoint</th><th>Workload</th><th>Baseline</th>${picks.map((_, i) => "<th>Run " + (i + 1) + "</th>").join("")}<th>Latest flags</th></tr></thead>
 <tbody>${latest.map((row, i) => `<tr><td>${safe(row.provider)}</td><td>${row.group === "all" ? "Overall" : row.group}</td><td>${Math.round(row.baseline.p95)}</td>${picks.map((p, j) => `<td><button class="pulse ${p[i].flags.length ? "breach" : ""}" data-do="reading" data-i="${i}" data-k="${j}">${Math.round(p[i].candidate.p95)}</button></td>`).join("")}<td>${row.flags.join(", ") || "Clear"}</td></tr>`).join("")}</tbody></table></div>
 <div class="footnote">Alerts compare each run with the fixed baseline. Accuracy and schema drop over 5 points, any availability loss, p95 up over 35% and 150 ms, cost per correct up over 20%, or missing previously reported spend. ${local ? "The case matrix shows run 1. Timing includes local machine load." : ""}</div>`;
}

export function lossTable(weight: number) {
  const [a, b] = study.measured.map((r) => r.summary);
  const options = [
    { name: "First attempt", wrong: a.total - a.direct, held: 0 },
    { name: "Same prompt", wrong: a.escaped, held: a.abstained },
    { name: "Guided retry", wrong: b.escaped, held: b.abstained },
    { name: "Review all", wrong: 0, held: a.total },
  ]
    .map((r) => ({ ...r, loss: r.wrong * weight + r.held }))
    .sort((x, y) => x.loss - y.loss);
  return `<p>Lowest estimated cost · <strong>${options
    .filter((x) => x.loss === options[0].loss)
    .map((x) => x.name)
    .join(" or ")}</strong></p>
 <div class="scroll"><table class="loss"><thead><tr><th>Strategy</th><th>Wrong</th><th>Held</th><th>Cost units</th></tr></thead><tbody>
 ${options.map((x) => `<tr><td>${x.name}</td><td>${x.wrong}</td><td>${x.held}</td><td>${Number(x.loss.toFixed(2))}</td></tr>`).join("")}</tbody></table></div>
 <p>The hint saved ${a.abstained - b.abstained} reviews and allowed ${b.escaped - a.escaped} additional errors. The retry strategies break even at ${((a.abstained - b.abstained) / (b.escaped - a.escaped)).toFixed(2)} reviews per error.</p>
 <p>Illustrative only. One review costs one unit and is assumed to resolve the case correctly. Cost equals reviews plus accepted errors times the slider value. Excludes inference, delays and human mistakes. Uses all 48 tasks.</p>`;
}
