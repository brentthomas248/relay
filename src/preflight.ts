import { jobs, type Plan } from "./collector.ts";
import { object } from "./engine.ts";

function source(p: Plan) {
  if (p.transport) throw Error("Only hosted plans have a public catalog.");
  return "https://openrouter.ai/api/v1/models/" + p.model + "/endpoints";
}

function price(value: unknown) {
  if (typeof value !== "string" || !/^(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value))
    return null;
  const amount = Number(value) * 1e6;
  return Number.isFinite(amount) ? Number(amount.toPrecision(12)) : null;
}

// A status failure is independent of parameter support. Report every blocker.
export function preflight(p: Plan, snapshot: unknown) {
  const url = source(p);
  if (
    !object(snapshot) || snapshot.source !== url || typeof snapshot.at !== "string" ||
    !Number.isFinite(Date.parse(snapshot.at)) || !object(snapshot.data) ||
    snapshot.data.id !== p.model || !Array.isArray(snapshot.data.endpoints)
  ) throw Error("Expected a dated endpoint snapshot for the configured model.");
  const records: unknown[] = snapshot.data.endpoints;
  const endpoints = p.endpoints.map(e => {
    const matches = records.filter(object).filter(r => r.tag === e.slug);
    const record = matches.length === 1 && matches[0].provider_name === e.name ? matches[0] : null;
    const blockers: string[] = [];
    const status = typeof record?.status === "number" ? record.status : null;
    const params = Array.isArray(record?.supported_parameters) ? record.supported_parameters : [];
    const selection = record?.supports_tool_choice;
    const namedFunction = object(selection) && typeof selection.function === "boolean"
      ? selection.function : null;
    const pricing = object(record?.pricing) ? record.pricing : {};
    const inputUSDPerMillion = price(pricing.prompt);
    const outputUSDPerMillion = price(pricing.completion);
    if (!record) {
      blockers.push(matches.length > 1 ? "Ambiguous endpoint tag" : "Endpoint identity unavailable");
    } else {
      if (status !== 0) blockers.push("Catalog status " + (status ?? "unknown") + " (expected 0)");
      for (const key of ["tools", "tool_choice", "temperature", "max_tokens"])
        if (!params.includes(key)) blockers.push("Missing parameter " + key);
      if (!namedFunction) blockers.push("Named function selection unverified");
      if (inputUSDPerMillion === null) blockers.push("Missing or invalid input price");
      if (outputUSDPerMillion === null) blockers.push("Missing or invalid output price");
    }
    return {
      ...e, status, namedFunction, inputUSDPerMillion, outputUSDPerMillion,
      quantization: typeof record?.quantization === "string" ? record.quantization : null,
      ok: !blockers.length, blockers,
    };
  });
  return {
    at: snapshot.at, source: url, model: p.model, requestsPerRun: jobs(p).length,
    ok: endpoints.every(e => e.ok), endpoints,
  };
}

export async function checkHosted(p: Plan, send: typeof fetch = fetch) {
  const url = source(p);
  const response = await send(url, { redirect: "error", signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw Error("Catalog error " + response.status);
  const body: unknown = await response.json();
  return preflight(p, {
    source: url, at: new Date().toISOString(), data: object(body) ? body.data : null,
  });
}
