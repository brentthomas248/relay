import { readFileSync } from "node:fs";
import { jobs, plan } from "./src/collector.ts";
import { suite } from "./src/cases.ts";
import { preflight } from "./src/preflight.ts";
import { remaining, inventory, measure, replayPair } from "./src/readiness.ts";

const [mode, file, id] = process.argv.slice(2);
const base = "https://openrouter.ai/api/v1";
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const print = (value) => console.log(JSON.stringify(value, null, 2));

async function get(path, headers = {}) {
  const res = await fetch(base + path, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw Error("GET " + path + " HTTP " + res.status);
  return res.json();
}

async function run() {
  if (mode === "inventory" && file && id) return inventory(read(file), id);
  const alternate = file === "--30b" && mode !== "local";
  if (!["catalog", "local", "hosted"].includes(mode) || (file && !alternate) || id)
    throw Error("Use catalog, local, hosted [--30b] or inventory FILE MODEL.");
  const local = mode === "local";
  const config = plan(
    read(
      new URL(
        "./examples/" + (local ? "local" : alternate ? "openrouter-30b" : "openrouter") + ".json",
        import.meta.url,
      ),
    ),
  );
  if (config.endpoints.length !== 2 || local !== Boolean(config.transport))
    throw Error("Expected a matched pair.");
  const tasks = local ? suite : [0, 16, 32, 4, 20, 36].map((i) => suite[i]);
  const rows = [];
  const replay = [];
  const report = { mode, at: new Date().toISOString(), model: config.model, rows, replay };
  let key;
  if (!local) {
    const listing = await get("/models");
    const path = "/models/" + config.model + "/endpoints";
    const { data } = await get(path);
    const { ok, endpoints, source, at } = preflight(config, {
      source: base + path,
      at: new Date().toISOString(),
      data,
    });
    report.catalog = { source, at, ok, endpoints, modelListing: inventory(listing, config.model) };
    const { context, outputLimit, features, pricing } = report.catalog.modelListing.checks;
    if (
      !ok ||
      !context ||
      !outputLimit ||
      !features ||
      !pricing ||
      endpoints.some((e) => e.inputUSDPerMillion > 1 || e.outputUSDPerMillion > 2)
    ) {
      process.exitCode = 2;
      return {
        ...report,
        decision: "Hold before inference. Inspect status, capabilities and prices.",
      };
    }
    if (mode === "catalog")
      return { ...report, decision: "Catalog only. Recheck before any call." };
    key = process.env.OPENROUTER_API_KEY;
    if (!key) throw Error("OPENROUTER_API_KEY required for hosted mode.");
  }
  const headers = { "Content-Type": "application/json" };
  if (key) headers.Authorization = "Bearer " + key;
  let spent = 0;
  let budget = 0;
  async function closeReport(result) {
    if (local || !budget) return result;
    // Reuse this process's credential even when the run stopped early.
    // A delayed usage counter must never trigger another inference attempt.
    try {
      const { data } = await get("/key", headers);
      const delta = budget - data.limit_remaining;
      if (!Number.isFinite(data.limit_remaining) || delta < 0) throw Error();
      const matched = !result.stoppedAt && Math.abs(delta - spent) < 1e-8;
      return {
        ...result,
        reconciliation: {
          keyDeltaUSD: Number(delta.toFixed(10)),
          status: matched ? "matched" : "unsettled",
        },
      };
    } catch {
      return { ...result, reconciliation: { status: "unavailable" } };
    }
  }
  for (const [i, task] of tasks.entries()) {
    const pair = jobs(config, [task]);
    if (i % 2) pair.reverse();
    for (const stream of i % 2 ? [true, false] : [false, true]) {
      const observations = [];
      for (const job of pair) {
        try {
          if (!local) {
            const left = remaining((await get("/key", headers)).data);
            if (!rows.length) budget = left;
            if (Math.min(left, budget - spent) < 0.01) throw Error("Budget exhausted.");
          }
          const url = local
            ? "http://127.0.0.1:" + job.port + "/v1/chat/completions"
            : base + "/chat/completions";
          const body = { ...job.request, stream };
          if (stream) body.stream_options = { include_usage: true };
          const start = performance.now();
          const res = await fetch(url, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
            redirect: "error",
            signal: AbortSignal.timeout(45000),
          });
          const row = await measure(res, { stream, task, provider: job.provider, local }, () =>
            Math.max(1, Math.round(performance.now() - start)),
          );
          rows.push(row);
          observations.push(row);
          spent += row.cost ?? 0;
          if (row.status === "schema" || row.status === "error")
            throw Error("Tool contract failed.");
        } catch (e) {
          process.exitCode = 2;
          return closeReport({
            ...report,
            decision: "Hold. Stopped at first failure.",
            stoppedAt: {
              id: task.id,
              provider: job.provider,
              stream,
              reason: e instanceof Error ? e.message : "Request failed",
            },
            observedCost: local ? null : spent,
          });
        }
      }
      if (i % 2) observations.reverse();
      replay.push(replayPair(...observations));
    }
  }
  const summary = config.endpoints.flatMap(({ name }) =>
    [false, true].map((stream) => {
      const group = rows.filter((r) => r.provider === name && r.stream === stream);
      const mean = (field) => Math.round(group.reduce((n, r) => n + r[field], 0) / group.length);
      return {
        provider: name,
        stream,
        n: group.length,
        correct: group.filter((r) => r.status === "pass").length,
        meanFirstMs: stream ? mean("firstMs") : null,
        meanMs: mean("ms"),
        meanEndToEndTPS: mean("endToEndTokensPerSecond"),
        cost: local ? null : group.reduce((n, r) => n + r.cost, 0),
      };
    }),
  );
  return closeReport({
    ...report,
    summary,
    observedCost: local ? null : spent,
    decision: replay.some((r) => r.outcome === "wrong")
      ? "Hold. A wrong decision passed the guard."
      : "Small sample only. Review withheld calls before further testing.",
  });
}
try {
  print(await run());
} catch (e) {
  console.error(e.message);
  process.exitCode = 2;
}
