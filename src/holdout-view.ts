import { summarizeHoldout, type Scored } from "./holdout-score.ts";
import { groups } from "./cases.ts";

declare const __HOLDOUT__: Scored[];
export const results = __HOLDOUT__;
const labels = {
  first: "First attempt", guard: "Guard only", same: "Same prompt",
  guided: "Guided retry", rules: "Deterministic",
};
const formats = { original: "Original layout", delimited: "Rearranged labels", prose: "Prose" };
const safe = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const json = (x: unknown) => safe(JSON.stringify(x));

export function headline() {
  const { total, totals } = summarizeHoldout(results);
  const [, , , guided, rules] = totals;
  return `<div><div class="kicker">FROZEN POLICY &nbsp; / &nbsp; ${total} UNSEEN PROMPTS</div>
    <h2>Which decisions got through?</h2>
    <p>Deterministic rules returned ${rules.correct} correct decisions and ${rules.wrong} errors.
    The guided policy returned ${guided.correct} correct and ${guided.wrong} wrong.</p></div>
    <button class="primary" data-do="holdout">Inspect holdout →</button>`;
}

export function holdoutView(format = "", group = "", id = "") {
  const rows = results.filter(r => (!format || r.format === format) && (!group || r.group === group));
  const row = rows.find(r => r.id === id) ?? rows[0];
  const s = summarizeHoldout(rows);
  const option = (key: string, name: string, value: string) =>
    `<option value="${key}" ${key === value ? "selected" : ""}>${name}</option>`;
  const trace = (title: string, call: Scored["same"]) => !call ? "" :
    `<h3>${title} · ${call.pass ? "Correct" : "Incorrect"} · ${Math.round(call.ms)} ms</h3>
      <p>${safe(call.reason ?? "Passed the guard")}</p><pre>${json(call.actual)}</pre>`;
  return `<p>48 fictional scenarios in three formats. Each model path shares the same first answer. Held results would require human review.</p>
    <div class="holdFilters"><label>Format<select id="holdFormat"><option value="">All formats</option>
    ${Object.entries(formats).map(([key,name]) => option(key,name,format)).join("")}</select></label>
    <label>Workload<select id="holdGroup"><option value="">All workloads</option>
    ${groups.map(g => option(g,g,group)).join("")}</select></label></div>
    <div class="scroll"><table class="loss" id="holdTable"><thead><tr>
    <th>${s.total} prompts</th><th>Correct</th><th>Wrong</th><th>Held</th><th>Calls</th><th>p95</th>
    </tr></thead><tbody>${s.totals.map(t =>
      `<tr><td>${labels[t.method]}<small>${t.calls} calls${t.p95 === null ? "" : " · p95 " + Math.round(t.p95) + " ms"}</small></td><td>${t.correct}</td><td>${t.wrong}</td><td>${t.held}</td><td>${t.calls}</td><td>${t.p95 === null ? "—" : Math.round(t.p95) + " ms"}</td></tr>`
    ).join("")}</tbody></table></div>
    <p>${s.retried ? `On ${s.retried} retries, ${s.sameExact} unchanged and ${s.guidedExact} guided answers matched the key. The guard withheld ${s.guidedWithheld} correct guided answers.` : "No retries triggered."}</p>
    <p>Compared with repeating the prompt, guidance gained ${s.guidedWins} correct decisions, lost ${s.guidedLosses} and introduced ${s.guidedNewErrors} new errors.</p>
    <label class="holdCase">Inspect a prompt by guided outcome<select id="holdId">${rows.map(r => option(r.id,
      r.id + " · " + (r.result.guided === null ? "Held" : r.result.guided ? "Correct" : "Wrong"),row.id)).join("")}
    </select></label>
    <p class="holdPrompt">${safe(row.prompt)}</p>
    <h3>Answer key</h3><pre>${json(row.expected)}</pre>
    <h3>Deterministic rules</h3>${row.rules ? "<pre>" + json(row.rules) + "</pre>" : "<p>Unsupported format. Held for review.</p>"}
    ${trace("First attempt",row.direct)}${trace("Same prompt",row.same)}${trace("Guided retry",row.guided)}`;
}
