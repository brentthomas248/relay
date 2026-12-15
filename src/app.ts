import { catalogView, hostedView, review } from "./review.ts";
import { headline, holdoutView, results } from "./holdout-view.ts";
import { study, findings, evidence, lossTable, simView, signalsView } from "./experiment.ts";
import { detect } from "./signals.ts";
import { replay, type Policy } from "./fallback.ts";
import { handoff } from "./handoff.ts";
import { backtest } from "./routing.ts";
import { argsOf, probe } from "./lab.ts";
import { demo } from "./demo.ts";
import { groups, runs, type Run } from "./cases.ts";
import { choose, parse, labels, summarize, type Summary, type Goal, type Gate } from "./engine.ts";

const $ = (id: string) => document.getElementById(id)!;
const control = (id: string) =>
  document.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("#" + id)!;
const fileInput = document.querySelector<HTMLInputElement>("#file")!;
const dialog = document.querySelector("dialog")!;
const esc = (s: unknown) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const pct = (n: number) => Number(n.toFixed(1)) + "%";
const change = (n: number) => (n > 0 ? "+" : "") + Number(n.toFixed(1)) + " pp";
const usd = (n: number | null, d = 3) => (n === null ? "—" : "$" + n.toFixed(d));
const ms = (n: number) => Math.round(n).toLocaleString("en-US") + " ms";
const names = { baseline: "Baseline", candidate: "Candidate" };
const icons: Record<string, string> = {
  up: "M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5",
  down: "M12 3v13m-5-5 5 5 5-5M4 15v5h16v-5",
  play: "M6 4v16l13-8Z",
  prev: "m15 6-6 6 6 6",
  next: "m9 6 6 6-6 6",
  check: "M3 12l6 6L21 6",
  alert: "M12 6v8m0 4v.5",
  expand: "M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5",
};
const icon = (key: string) =>
  '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" fill="' +
  (key === "play" ? "currentColor" : "none") +
  '" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="' +
  icons[key] +
  '"/></svg>';
for (const i of document.querySelectorAll<HTMLElement>("[data-icon]"))
  i.innerHTML = icon(i.dataset.icon!);
const symbols = [
  "M4 12 12 4 20 12 12 20Z M9 12l3-3 3 3-3 3Z",
  "M5 16 12 4 19 16M7 20h10M12 12v7",
  "M6 18V8M12 20V4M18 16V9",
  "M4 6 12 19 20 6M9 5l3 5 3-5",
];
const tones = ["#4155be", "#087964", "#c57316", "#8b51ac"];
function mark(i: number) {
  return `<svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="${tones[i % 4]}"/><path d="${symbols[i % 4]}" stroke="white" fill="none" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}
let source: unknown = study.paired,
  data = parse(source),
  run: Run = "candidate",
  group = "all",
  stats = summarize(data, group, run);
let selected = 0,
  index = 0;
let replaying = false;
const active = () => stats[selected].rows[index];
const short = (s: string) => (s.length > 10 ? s.slice(0, 9) + "…" : s);
const provider = (s: Summary, i: number, full = false) =>
  `<button class="provider" data-do="provider" data-i="${i}" title="${esc(s.provider)}">${mark(i)}${esc(full ? s.provider : short(s.provider))}</button>`;
function selectFailure() {
  selected = Math.max(
    0,
    stats.findIndex((s) => s.rows.some((r) => r.status === "wrong")),
  );
  index = Math.max(
    0,
    stats[selected].rows.findIndex((r) => !r.pass),
  );
}
function refresh() {
  stats = summarize(data, group, run);
  const local = source === study.paired;
  $("origin").textContent = local
    ? "Recorded locally"
    : data.origin === "synthetic"
      ? "Synthetic replay"
      : "Imported capture";
  $("origin").classList.toggle("recorded", local);
  $("holdout").hidden = !local;
  $("holdout").innerHTML = local ? headline() : "";
  $("study").hidden = !local;
  $("study").innerHTML = local ? findings() : "";
  $("signals").innerHTML = signalsView(data, group, local);
  simulate();
  const n = stats[0].n;
  $("summary").innerHTML =
    `<b>${esc(data.model)}</b><span>${stats.length} providers</span><span>${n} cases each</span><span>${n * stats.length * 2} requests across both runs</span><span>${data.structured ? "JSON schema" : "Tool calls"}</span>`;
  $("switch").innerHTML = runs
    .map((r) => `<button data-do="${r}" aria-pressed="${run === r}">${names[r]}</button>`)
    .join("");
  const buckets = group === "all" ? groups : [group];
  const cellStyle = `class="cells" style="--groups:${buckets.length}"`;
  $("grid").innerHTML =
    `<div class="track"><span class="cap">Provider</span><div ${cellStyle}>${buckets.map((g) => `<button class="groupname" data-do="group" data-name="${g}">${g}</button>`).join("")}</div><span class="cap end">Success</span></div>` +
    stats
      .map(
        (s, i) =>
          `<div class="track">${provider(s, i)}<div ${cellStyle}>${buckets
            .map(
              (g) =>
                `<div class="part">${s.rows
                  .map((r, k) => {
                    const t = esc(
                      s.provider + " · " + r.spec.id + " · " + labels[r.status] + " · " + ms(r.ms),
                    );
                    return r.spec.group === g
                      ? `<button class="tile ${r.status}" title="${t}" aria-label="${t}" data-do="trace" data-i="${i}" data-k="${k}"></button>`
                      : "";
                  })
                  .join("")}</div>`,
            )
            .join("")}</div><strong>${pct(s.pass)}</strong></div>`,
      )
      .join("");
  $("legend").innerHTML = Object.entries(labels)
    .map(([k, label]) => `<span><i class="key ${k}"></i>${label}</span>`)
    .join("");
  const worst = stats.reduce((a, b) => (b.formed - b.success > a.formed - a.success ? b : a));
  const wrong = worst.formed - worst.success;
  $("story").innerHTML = wrong
    ? `<h3>${esc(worst.provider)} passed ${worst.formed} schema checks but solved ${worst.success} tasks</h3><p>${wrong} valid ${wrong === 1 ? "call returned a wrong value" : "calls returned wrong values"}. ${run === "candidate" && worst.losses ? worst.losses + " newly failing " + (worst.losses === 1 ? "case" : "cases") + " since baseline." : "Schema validation alone would miss these errors."}</p><button class="inline" data-do="inspect" data-i="${stats.indexOf(worst)}">Inspect ${wrong === 1 ? "the mismatch" : "mismatches"} →</button>`
    : `<h3>Every valid call matched the expected values</h3><p>Inspect invalid calls or request errors separately. Select a case to see its evidence.</p>`;
  $("paired").innerHTML =
    `<div class="sectionhead"><h2>Baseline vs. candidate</h2><button data-do="methods" class="inline">How to read this</button></div><div class="scroll"><table><thead><tr><th>Endpoint</th><th>Baseline</th><th>Candidate</th><th>Change</th><th>Fixed</th><th>Regressed</th><th>Exact p</th></tr></thead><tbody>${stats
      .map((s, i) => {
        const old = s.success - (run === "baseline" ? 0 : s.wins - s.losses);
        return `<tr><td>${provider(s, i, true)}</td><td>${old}/${n}</td><td>${old + s.wins - s.losses}/${n}</td><td>${change(s.delta)}</td><td>${s.wins}</td><td>${s.losses ? `<button class="inline" data-do="loss" data-i="${i}">${s.losses} ${s.losses === 1 ? "case" : "cases"}</button>` : "0"}</td><td>${s.p < 0.0001 ? "&lt;0.0001" : s.p.toFixed(4)}</td></tr>`;
      })
      .join(
        "",
      )}</tbody></table></div><p class="footnote">Matched by provider and case. ${data.origin === "synthetic" ? "These simulated shifts demonstrate the test only." : "Exploratory comparison. Check for confounding changes."}</p>`;
  detail();
  policy();
}
function detail() {
  const row = active(),
    s = row.spec,
    other = counterpart();
  document.querySelectorAll<HTMLButtonElement>(".tile").forEach((t) => {
    const on = selected === Number(t.dataset.i) && index === Number(t.dataset.k);
    t.setAttribute("aria-pressed", String(on));
    t.tabIndex = on ? 0 : -1;
  });
  $("detail").innerHTML =
    `<div class="sectionhead"><h2>Trace inspector</h2><div class="cycle"><button data-do="prev" aria-label="Previous case">${icon("prev")}</button><button data-do="next" aria-label="Next case">${icon("next")}</button></div></div>
 <div class="traceId">${mark(selected)}${esc(row.provider)} <code>${s.id}</code><span class="tag ${row.status}-text">${labels[row.status]}</span></div>
 <p class="traceprompt">${esc(s.prompt)}</p>
 <div class="comparison"><div class="val"><span>Field</span><span>Expected</span><span>Returned</span></div>${Object.entries(
   s.expected,
 )
   .map(([k, v]) => {
     const diff = row.diff.includes(k);
     return `<div class="val"><span>${k}</span><span class="${diff ? "good" : ""}">${esc(v)}</span><span class="${diff ? "bad" : ""}" title="${esc(row.actual?.[k] ?? "")}">${esc(short(String(row.actual?.[k] ?? "—")))}</span></div>`;
   })
   .join("")}</div>
 <p class="note">${row.reason} ${names[other.run]} · ${labels[other.status].toLowerCase()}.</p>
 <div class="bottom"><span>${ms(row.ms)} &nbsp;·&nbsp; ${usd(row.cost, 6)}</span><button data-do="sandbox">Test edit</button><button data-do="raw">${icon("expand")} View trace</button></div>`;
}
function counterpart() {
  const row = active();
  return data.rows.find(
    (r) => r.run !== run && r.provider === row.provider && r.spec.id === row.spec.id,
  )!;
}
function options() {
  const floor = +control("floor").value,
    limit = +control("limit").value;
  const goal: Goal = control("goal").value === "cost" ? "cost" : "latency";
  const gate: Gate = control("gate").value === "pass" ? "pass" : "schema";
  return { floor, limit, goal, gate };
}
function policy() {
  const { floor, limit, goal, gate } = options();
  $("q").textContent = pct(floor);
  $("l").textContent = ms(limit);
  const [best] = choose(stats, floor, limit, goal, gate);
  const [alternative] = choose(stats, floor, limit, goal, gate === "pass" ? "schema" : "pass");
  const alert = !best || gate === "schema";
  $("decision").classList.toggle("warn", alert);
  const alt =
    alternative !== best
      ? ` ${gate === "pass" ? "Schema only" : "Task success"} would ${alternative ? "pick " + esc(alternative.provider) : "abstain"}.`
      : "";
  $("decision").innerHTML =
    icon(alert ? "alert" : "check") +
    `<div><strong>${best ? "Route to " + esc(best.provider) : "No eligible provider"}</strong> · ${best ? (goal === "cost" ? usd(best.cost) + " per 1,000 correct" : ms(best.p95) + " p95") + ", " + pct(best.pass) + " task success." : "Inspect the exclusions below."}${alt}${gate === "schema" ? " Schema alone can admit wrong answers." : ""}</div>`;
  $("backtest").innerHTML = backtest(data, options())
    .map(({ group: segment, baseline, held, stillEligible, suggested }) => {
      const heldResult =
        baseline && held
          ? esc(baseline.provider) +
            " · " +
            baseline.success +
            "/" +
            baseline.n +
            " → " +
            held.success +
            "/" +
            held.n
          : "No baseline route";
      return `<button data-do="segment" data-name="${segment}" aria-pressed="${group === segment}"><b>${segment} ↗</b>
   <span>${heldResult}</span><strong class="${stillEligible === false ? "no" : ""}">${stillEligible === false ? "Failed policy · " : ""}${suggested ? "Now " + esc(suggested.provider) : "Abstain"}</strong></button>`;
    })
    .join("");
  $("ranking").innerHTML = stats
    .map((s, i) => {
      const why = [];
      if (s[gate] < floor) why.push("Quality");
      if (s.p95 > limit) why.push("Latency");
      if (!s.success) why.push("No passes");
      if (s.cost === null && goal === "cost" && s.success) why.push("Cost unknown");
      return `<tr><td>${provider(s, i, true)}</td><td>${pct(s.schema)}</td><td><b>${pct(s.pass)}</b> <small>${s.success}/${s.n}</small></td><td>${pct(s.availability)}</td><td>${ms(s.p95)}</td><td title="Timed samples: ${s.timed}">${s.speed?.toFixed(1) ?? "—"}</td><td>${usd(s.cost)}</td><td><span class="tag ${why.length ? "fail" : s === best ? "win" : ""}">${why.join(" + ") || (s === best ? "Selected" : "Eligible")}</span></td></tr>`;
    })
    .join("");
}
function show(title: string, body: string) {
  $("dialogtitle").textContent = title;
  $("modalbody").innerHTML = body;
  if (!dialog.open) dialog.showModal();
}
function sandbox() {
  const row = active();
  show(
    "Test a correction",
    `<p>${esc(row.provider)} · ${row.spec.id} · ${labels[row.status]}</p>
 <p>${esc(row.spec.prompt)}</p>
 <h3>Reference</h3><pre>${esc(JSON.stringify(row.spec.expected, null, 2))}</pre>
 <label>New arguments for ${esc(row.spec.name)}<textarea id="trial" maxlength="4096" rows="6" spellcheck="false"></textarea></label>
 <div class="trialrow"><button class="primary" data-do="score">Score edit</button><button class="inline" data-do="restore">Restore observed</button></div>
 <p id="trialgrade" role="status"></p><p>This tests replacement fields against the task schema. The captured result and routing policy stay unchanged.</p>`,
  );
  let text = argsOf(row);
  try {
    text = JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    /* keep malformed payloads editable */
  }
  control("trial").value = text;
  scoreEdit();
}
function scoreEdit() {
  const result = probe(active(), control("trial").value);
  $("trialgrade").textContent = labels[result.status] + " · " + result.reason;
  $("trialgrade").className = result.pass ? "ok" : "no";
}
function raw() {
  const r = active(),
    b = counterpart(),
    s = stats[selected];
  show(
    r.provider + " / " + r.spec.id,
    `<p>${esc(r.spec.prompt)}</p><h3>Reference · ${r.spec.name}</h3><pre>${esc(JSON.stringify(r.spec.expected, null, 2))}</pre>` +
      [r, b]
        .map(
          (x) =>
            `<h3>${names[x.run]} · ${labels[x.status]}</h3><p>${x.reason} ${ms(x.ms)} total · ${x.firstMs === null ? "No first-token timing" : ms(x.firstMs) + " to first token"} · ${usd(x.cost, 7)}</p><pre>${esc(JSON.stringify(x.response, null, 2))}</pre>`,
        )
        .join("") +
      `<p>Endpoint · ${s.n} cases · ${pct(s.pass)} success · 95% Wilson interval ${s.interval.map(pct).join(" – ")} · ${s.timed} samples with token timing</p>`,
  );
}
function methods() {
  show(
    "What Relay measures",
    `<p>One model, two runs and the same 48 cases per provider. Local runs require one JSON object. Hosted runs and the synthetic demo require one tool call. Relay scores responses locally and never executes a tool.</p>
 <h3>Read the matrix</h3><p>Each tile represents one request. Click a tile or focus it and use the arrow keys. A coral mark means the shape is valid and a value is wrong. A striped mark means a tool call is missing or malformed. Dark marks are request failures.</p>
 <h3>Quality and cost</h3><p>Schema and task success both divide by all attempts. Tasks require exact field matches. Availability excludes request errors. Cost sums every reported charge, including failed tasks, then divides by correct tasks and multiplies by 1,000. Missing charges disable cost ranking.</p>
 <h3>Speed</h3><p>p95 is nearest-rank end-to-end time, including failures. Tokens/s is the median of completion tokens after the first divided by seconds from first token to completion. Unmeasured rates stay blank.</p>
 <h3>Policy and uncertainty</h3><p>Quality and latency limits are inclusive. Ties favor higher task success, then provider name. Wilson intervals describe the observed success fraction. Exact two-sided McNemar tests compare wins to losses, assuming independent pairs. These are related fixtures, with multiple comparisons and no correction. Use the results for debugging, never as population estimates or release approval.</p>
 <h3>Provenance</h3><p>The local experiment uses Qwen2.5-Coder 7B on two local serving engines. These share model weights and can make correlated errors. The synthetic demo uses fictional endpoints, seed 73 and injected faults. Replaying scores the same inputs again. Imported provenance is self-reported. Nothing leaves your browser.</p>
 <p><a href="https://openrouter.ai/blog/announcements/auto-exacto/" target="_blank" rel="noreferrer">Read OpenRouter’s engineering post</a></p>`,
  );
}
function exportsMenu() {
  show(
    "Export this evaluation",
    `<p>${esc(data.model)} · ${data.origin} · ${names[run]} · ${esc(group)}</p>
 <button class="download" data-do="report">Decision report (.json)<small>Policy, selected route, paired statistics and confidence intervals</small></button>
 <button class="download" data-do="handoff">Provider handoff (.txt)<small>${esc(active().provider)} / ${active().spec.id} · Input, paired values and affected cases. Review before sharing.</small></button>
 <button class="download" data-do="csv">Case outcomes (.csv)<small>Current view with timing, cost and fields that failed</small></button>
 <button class="download" data-do="capture">Full replay (.json)<small>Both runs, including raw responses. Keep sensitive captures private.</small></button>`,
  );
}
function download(kind: string) {
  const { floor, limit, goal, gate } = options();
  const route = choose(stats, floor, limit, goal, gate)[0]?.provider ?? null;
  const report = {
    version: "relay.report.v1",
    model: data.model,
    origin: data.origin,
    group,
    run,
    policy: options(),
    route,
    workloadBacktest: backtest(data, options()),
    fallback: replay(data, group, run, routePolicy()),
    signals: detect(data),
    ...(source === study.paired
      ? { holdout: results, measuredRuns: study.measured.map((d) => d.summary), history: study.history }
      : {}),
    metrics: stats.map((s) => ({ ...s, rows: undefined })),
  };
  const csv = [
    "provider,case,run,status,ms,cost_usd,different_fields",
    ...stats.flatMap((s) =>
      s.rows.map((r) =>
        [r.provider, r.spec.id, r.run, r.status, r.ms, r.cost ?? "", r.diff.join("|")].join(","),
      ),
    ),
  ].join("\n");
  const [extension, mime, content] =
    kind === "handoff"
      ? ["txt", "text/plain", handoff(data, active())]
      : kind === "csv"
        ? ["csv", "text/csv", csv]
        : [
            "json",
            "application/json",
            JSON.stringify(kind === "report" ? report : source, null, 2),
          ];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type: mime + ";charset=utf-8" }));
  a.download = "relay-" + kind + "." + extension;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  dialog.close();
}
function routePolicy(): Policy {
  return {
    primary: control("primary").value,
    backup: control("backup").value,
    guard: control("guard").value === "schema" ? "schema" : "rules",
    deadline: +control("deadline").value,
  };
}
function simulate() {
  $("deadlineLabel").textContent = ms(+control("deadline").value);
  $("sim").innerHTML = simView(data, group, run, routePolicy());
}
function setup() {
  control("goal").value = data.structured ? "latency" : "cost";
  control("floor").value = "90";
  control("limit").value = "1200";
  control("gate").value = "pass";
  for (const id of ["primary", "backup"])
    $(id).innerHTML = data.providers.map((p) => "<option>" + esc(p) + "</option>").join("");
  control("backup").value = data.providers[1];
  control("deadline").value = "3000";
  control("guard").value = "rules";
}
function load(value: unknown) {
  const checked = parse(value);
  data = checked;
  source = value;
  setup();
  control("source").value = value === study.paired ? "local" : "imported";
  selected = 0;
  index = 0;
  run = "candidate";
  group = "all";
  control("group").value = "all";
  stats = summarize(data, group, run);
  selectFailure();
  refresh();
}
function move(dir: number, axis: number) {
  selected = (selected + axis + stats.length) % stats.length;
  index = (index + dir + stats[0].n) % stats[0].n;
  detail();
}
function focusTile() {
  document
    .querySelector<HTMLButtonElement>(".tile[aria-pressed=true]")
    ?.focus({ preventScroll: true });
}
function workload(value: string) {
  group = value;
  control("group").value = value;
  index = 0;
  stats = summarize(data, group, run);
  selectFailure();
  refresh();
}
document.addEventListener("keydown", (e) => {
  if (
    !(e.target instanceof HTMLElement) ||
    !e.target.matches(".tile") ||
    !e.key.startsWith("Arrow")
  )
    return;
  e.preventDefault();
  move(
    Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft"),
    Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp"),
  );
  focusTile();
});
document.addEventListener("click", (e) => {
  const el = e.target instanceof Element ? e.target.closest<HTMLButtonElement>("[data-do]") : null;
  if (!el) return;
  const { do: action, i, k, name } = el.dataset;
  switch (action) {
    case "baseline":
    case "candidate":
      run = action;
      refresh();
      break;
    case "group":
      workload(group === "all" ? name! : "all");
      break;
    case "trace":
      selected = Number(i);
      index = Number(k);
      detail();
      if (innerWidth <= 720) $("detail").scrollIntoView({ block: "nearest" });
      break;
    case "prev":
    case "next":
      move(action === "prev" ? -1 : 1, 0);
      document
        .querySelector<HTMLButtonElement>('[data-do="' + action + '"]')
        ?.focus({ preventScroll: true });
      break;
    case "provider":
    case "inspect":
    case "loss": {
      selected = Number(i);
      if (action === "loss") {
        run = "candidate";
        stats = summarize(data, group, run);
      }
      const candidates = stats[selected].rows.flatMap((r, j) => {
        const wasPass = data.rows.some(
          (x) =>
            x.run === "baseline" && x.provider === r.provider && x.spec.id === r.spec.id && x.pass,
        );
        return action === "provider" ||
          (action === "inspect" && r.status === "wrong") ||
          (action === "loss" && !r.pass && wasPass)
          ? [j]
          : [];
      });
      index =
        action === "provider"
          ? Math.max(
              0,
              stats[selected].rows.findIndex((x) => !x.pass),
            )
          : (candidates.find((j) => j > index) ?? candidates[0] ?? 0);
      refresh();
      $("detail").scrollIntoView({ block: "nearest" });
      focusTile();
      break;
    }
    case "segment":
      run = "candidate";
      workload(name!);
      $("grid").scrollIntoView({ block: "center" });
      focusTile();
      break;
    case "jump":
      $("fallback").scrollIntoView({ block: "start" });
      break;
    case "reading": {
      const row = (source === study.paired ? study.history[Number(k)] : detect(data)).filter(
        (r) => group === "all" || r.group === group,
      )[Number(i)];
      show(
        row.provider + " / " + row.group + " · Run " + (Number(k) + 1),
        "<p>" +
          (row.flags.join(", ") || "No thresholds crossed") +
          "</p><pre>" +
          esc(JSON.stringify(row, null, 2)) +
          "</pre>",
      );
      break;
    }
    case "path": {
      const x = replay(data, group, run, routePolicy()).rows[Number(i)];
      show(
        x.id +
          " · " +
          (x.selected ? (x.correct ? "Correct" : "Wrong answer accepted") : "Held for review"),
        x.attempts
          .map((a, j) => {
            const r = stats.find((s) => s.provider === a.provider)!.rows[Number(i)];
            return (
              "<h3>" +
              (j + 1) +
              " · " +
              esc(a.provider) +
              " · " +
              ms(a.ms) +
              "</h3><p>" +
              esc(a.reason ?? "Accepted by guard") +
              "</p><pre>" +
              esc(JSON.stringify(r.actual, null, 2)) +
              "</pre>"
            );
          })
          .join("") +
          "<p>Reference used for scoring only</p><pre>" +
          esc(JSON.stringify(stats[0].rows[Number(i)].spec.expected, null, 2)) +
          "</pre>",
      );
      break;
    }
    case "losses": {
      show(
        "When is review cheaper?",
        `<label><span>Cost of one accepted error <output id="weightValue">5 reviews</output></span><input id="weight" type="range" min="1" max="12" value="5" step="0.1"></label><div id="lossTable" aria-live="polite">${lossTable(5)}</div>`,
      );
      $("weight").oninput = () => {
        const n = +control("weight").value;
        $("weightValue").textContent = n + (n === 1 ? " review" : " reviews");
        $("lossTable").innerHTML = lossTable(n);
      };
      break;
    }
    case "holdout":
      show("Frozen policy on unseen prompts", holdoutView());
      break;
    case "evidence":
      show("Measured retry comparison", evidence());
      break;
    case "refund":
      show("Refund trace", holdoutView("original", "Refunds", "H-REF-01-original"));
      break;
    case "hosted":
      show("OpenRouter · Hosted comparison", hostedView());
      break;
    case "catalog":
      show("Endpoint preflight", catalogView());
      break;
    case "bench":
      document.body.classList.remove("reviewing");
      control("source").focus({ preventScroll: true });
      window.scrollTo(0, 0);
      break;
    case "overview":
      document.body.classList.add("reviewing");
      $("review").focus({ preventScroll: true });
      window.scrollTo(0, 0);
      break;
    case "changes":
      $("signals").scrollIntoView({ block: "start" });
      break;
    case "raw":
      raw();
      break;
    case "sandbox":
      sandbox();
      break;
    case "score":
      scoreEdit();
      break;
    case "restore":
      control("trial").value = argsOf(active());
      scoreEdit();
      break;
    case "methods":
      methods();
      break;
    case "close":
      dialog.close();
      break;
    case "export":
      exportsMenu();
      break;
    case "handoff":
    case "csv":
    case "capture":
    case "report":
      download(action);
      break;
    case "reset":
      control("floor").value = "90";
      control("limit").value = "1200";
      control("goal").value = data.structured ? "latency" : "cost";
      control("gate").value = "pass";
      policy();
      break;
    case "import":
      show(
        "Load paired responses",
        `<p>Choose a Relay v1 JSON capture, up to 12 MB. Use the CLI to prepare both runs. Incomplete or mismatched comparisons are rejected.</p><button class="download" data-do="pick">Choose local JSON</button><button class="download" data-do="demo">Restore synthetic demo</button>`,
      );
      break;
    case "pick":
      fileInput.click();
      break;
    case "demo":
      load(demo());
      control("source").value = "demo";
      dialog.close();
      $("notice").textContent = "";
      break;
    case "replay": {
      if (replaying) break;
      replaying = true;
      el.disabled = true;
      const start = performance.now();
      data = parse(source);
      refresh();
      const elapsed = performance.now() - start;
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
        document.querySelectorAll(".tile").forEach((tile, j) =>
          tile.animate(
            [
              { opacity: 0.2, transform: "scaleY(.45)" },
              { opacity: 1, transform: "scaleY(1)" },
            ],
            { duration: 230, delay: (j % stats[0].n) * 7 },
          ),
        );
      }
      $("notice").textContent =
        data.rows.length +
        " responses scored locally in " +
        elapsed.toFixed(1) +
        " ms. No API calls.";
      setTimeout(() => {
        replaying = false;
        el.disabled = false;
      }, 650);
      break;
    }
  }
});
fileInput.onchange = async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  try {
    if (file.size > 12_000_000) throw new Error("File exceeds 12 MB.");
    load(JSON.parse(await file.text()));
    dialog.close();
    $("notice").textContent =
      "Capture loaded. Review synthetic or recorded status before comparing results.";
  } catch (err) {
    show(
      "Import rejected",
      "<p>" +
        esc(
          err instanceof SyntaxError
            ? "Invalid JSON."
            : err instanceof Error
              ? err.message
              : "Unable to load file.",
        ) +
        " Your previous comparison is unchanged.</p>",
    );
  } finally {
    fileInput.value = "";
  }
};
$("group").insertAdjacentHTML(
  "beforeend",
  groups.map((g) => "<option>" + g + "</option>").join(""),
);
$("group").onchange = () => workload(control("group").value);
for (const id of ["goal", "gate", "floor", "limit"]) $(id).oninput = policy;
$("source").onchange = () => {
  const local = control("source").value === "local";
  load(local ? study.paired : demo());
  if (!local) control("source").value = "demo";
  $("notice").textContent = "";
};
$("modalbody").onchange = (e) => {
  if (!(e.target instanceof HTMLSelectElement)) return;
  const id = e.target.id;
  if (["holdFormat", "holdGroup", "holdId"].includes(id)) {
    $("modalbody").innerHTML = holdoutView(
      control("holdFormat").value, control("holdGroup").value, control("holdId").value,
    );
    $(id).focus({ preventScroll: true });
  }
  if (id === "example") {
    $("modalbody").innerHTML = evidence(+e.target.value);
    $("example").focus();
  }
};
for (const id of ["primary", "backup", "guard", "deadline"])
  $(id).oninput = () => {
    if (control("primary").value === control("backup").value)
      control(id === "primary" ? "backup" : "primary").value = data.providers.find(
        (p) => p !== control(id).value,
      )!;
    simulate();
  };
$("review").innerHTML = review();
setup();
selectFailure();
refresh();
