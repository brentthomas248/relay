import {
  readFileSync,
  writeFileSync,
  readdirSync,
  existsSync,
  renameSync,
  mkdirSync,
  unlinkSync,
  statSync,
} from "node:fs";
import { join, resolve, dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { parse } from "./src/engine.ts";
import { batch, collect } from "./collect.mjs";
import { plan, combine } from "./src/collector.ts";
import { detect, thresholds } from "./src/signals.ts";
import { digest, hash } from "./proof.mjs";

const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const stamp = (s) =>
  typeof s === "string" && Number.isFinite(Date.parse(s)) ? Date.parse(s) : NaN;
function emit(event) {
  console.log(JSON.stringify(event));
}
function scan(base, folder, file) {
  const fixed = digest({ base, thresholds });
  const state = existsSync(file)
    ? json(file)
    : { version: 1, fixed, last: stamp(base.started), active: [], history: [] };
  if (state.fixed !== fixed || state.version !== 1 || !Number.isFinite(state.last))
    throw Error("Baseline or policy changed. Start a new state file.");
  const issues = [],
    queue = [];
  for (const item of readdirSync(folder, { withFileTypes: true })) {
    if (!item.isFile() || !item.name.endsWith(".json")) continue;
    const path = join(folder, item.name);
    try {
      if (statSync(path).size > 12000000) throw Error("Capture exceeds 12 MB.");
      const candidate = json(path);
      const id = digest(candidate);
      if (state.history.some((e) => e.id === id)) continue;
      if (!Number.isFinite(stamp(candidate.started))) throw Error("Missing observation time.");
      const data = parse(combine(base, candidate, hash));
      queue.push({ id, name: item.name, time: stamp(candidate.started), data });
    } catch (e) {
      issues.push({ file: item.name, reason: e.message });
    }
  }
  const events = [];
  for (const { id, name, time, data } of queue.sort((a, b) => a.time - b.time)) {
    if (state.history.some((e) => e.id === id)) continue;
    if (time <= state.last) {
      issues.push({ file: name, reason: "Out-of-order observation." });
      continue;
    }
    const signals = detect(data);
    const active = signals.flatMap((r) =>
      r.flags.map((flag) => [r.provider, r.group, flag].join(" | ")),
    );
    const opened = active.filter((x) => !state.active.includes(x));
    const recovered = state.active.filter((x) => !active.includes(x));
    const event = {
      id,
      name,
      started: new Date(time).toISOString(),
      opened,
      recovered,
      active,
      observations: signals,
    };
    state.history.push(event);
    state.last = time;
    state.active = active;
    events.push(event);
  }
  if (events.length || !existsSync(file)) {
    const tmp = file + "." + process.pid + ".tmp";
    writeFileSync(tmp, JSON.stringify(state) + "\n", { flag: "wx", mode: 0o600, flush: true });
    renameSync(tmp, file);
  }
  for (const { observations, ...evt } of events) emit({ event: "observation", ...evt });
  return { issues, active: state.active, checked: state.history.length };
}
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      "sample-local": { type: "boolean" },
      watch: { type: "boolean" },
      seconds: { type: "string", default: "5" },
    },
  });
  if (positionals.length !== 3)
    throw Error(
      "node monitor.mjs baseline.json inbox/ history.json [--watch --seconds 5] [--sample-local --seconds 900]",
    );
  const [path, folder, file] = positionals.map((s) => resolve(s));
  const seconds = Number(values.seconds);
  if (
    !Number.isInteger(seconds) ||
    seconds < 1 ||
    seconds > 3600 ||
    dirname(file) === folder ||
    path === file ||
    dirname(path) === folder
  )
    throw Error("Keep baseline and history outside inbox. Use 1–3600 seconds.");
  const base = json(path);
  if (!Number.isFinite(stamp(base.started))) throw Error("Invalid baseline timestamp.");
  // Validate even an empty inbox before announcing readiness.
  combine(
    base,
    { ...base, run: "candidate", records: base.records.map((x) => ({ ...x, run: "candidate" })) },
    hash,
  );
  const p = plan(base.plan);
  if (
    values["sample-local"] &&
    (!values.watch || p.transport !== "loopback" || seconds < 60 || /cloud/i.test(p.model))
  )
    throw Error("Sampling requires --watch, at least 60 seconds between runs and a local model.");
  mkdirSync(folder, { recursive: true });
  const lock = file + ".lock";
  writeFileSync(lock, String(process.pid), { flag: "wx", mode: 0o600 });
  const abort = new AbortController();
  for (const name of ["SIGINT", "SIGTERM"]) process.once(name, () => abort.abort());
  try {
    let previous;
    do {
      let result = scan(base, folder, file);
      if (values["sample-local"] && !result.issues.length) {
        const sample = batch(p, "candidate");
        emit({ event: "sampling", started: sample.started });
        if (!(await collect(sample, "", abort.signal))) break;
        const name = join(folder, "sample-" + digest(sample));
        writeFileSync(name + ".tmp", JSON.stringify(sample) + "\n", {
          flag: "wx",
          mode: 0o600,
          flush: true,
        });
        renameSync(name + ".tmp", name + ".json");
        result = scan(base, folder, file);
      }
      if (previous !== digest(result)) emit({ event: "status", ...result });
      previous = digest(result);
      if (!values.watch) {
        process.exitCode = result.issues.length
          ? 1
          : result.active.length
            ? 2
            : result.checked
              ? 0
              : 3;
        break;
      }
      await delay(seconds * 1000, undefined, { signal: abort.signal }).catch((e) => {
        if (!abort.signal.aborted) throw e;
      });
    } while (!abort.signal.aborted);
  } finally {
    unlinkSync(lock);
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
