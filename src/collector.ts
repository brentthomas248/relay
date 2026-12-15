import { request, suite, version, type Run } from "./cases.ts";
import { object, parse, type Sample, type Capture } from "./engine.ts";

type Endpoint = { slug: string; name: string; port?: number };
export type Plan = { model: string; endpoints: Endpoint[]; transport?: "loopback" };
export function plan(input: unknown): Plan {
  if (
    !object(input) ||
    typeof input.model !== "string" ||
    !Array.isArray(input.endpoints) ||
    (input.transport !== undefined &&
      input.transport !== "loopback" &&
      input.transport !== "openrouter") ||
    !(
      input.transport === "loopback"
        ? /^[a-z0-9][a-z0-9._-]*:[a-z0-9._-]+$/i
        : /^[a-z0-9_][a-z0-9._-]+\/[a-z0-9._-]+$/i
    ).test(input.model) ||
    input.model.length > 80 ||
    input.endpoints.length < 2 ||
    input.endpoints.length > 8
  )
    throw Error("Specify one fixed model ID and 2–8 provider slugs and names.");
  const endpoints = input.endpoints.map((p: unknown) => {
    if (
      !object(p) ||
      typeof p.slug !== "string" ||
      typeof p.name !== "string" ||
      !/^[a-z0-9][a-z0-9._-]{0,63}(?:\/[a-z0-9._-]+){0,3}$/.test(p.slug) ||
      !/^[a-z0-9][a-z0-9. /_:+-]{0,79}$/i.test(p.name) ||
      p.name.trim() !== p.name
    )
      throw Error("Invalid provider name or slug.");
    if (input.transport === "loopback") {
      if (
        typeof p.port !== "number" ||
        !Number.isInteger(p.port) ||
        p.port < 1024 ||
        p.port > 65535
      )
        throw Error("Invalid local port.");
      return { slug: p.slug, name: p.name, port: p.port };
    }
    if (p.port !== undefined) throw Error("Ports require loopback transport.");
    return { slug: p.slug, name: p.name };
  });
  if (
    new Set(endpoints.map((p) => p.slug)).size !== endpoints.length ||
    new Set(endpoints.map((p) => p.name.toLowerCase())).size !== endpoints.length
  )
    throw Error("Duplicate provider identity.");
  if (input.transport === "loopback") {
    if (new Set(endpoints.map((e) => e.port)).size !== endpoints.length)
      throw Error("Duplicate port.");
    return { model: input.model, endpoints, transport: "loopback" };
  }
  return { model: input.model, endpoints };
}
export function jobs(config: Plan, tasks = suite) {
  // Rotate the first endpoint for each case. All endpoints see identical business inputs.
  const { model, endpoints } = config;
  return tasks.flatMap((s, i) =>
    endpoints.map((_, k) => {
      const p = endpoints[(k + i) % endpoints.length];
      const body = request(s, model, p.slug);
      if (config.transport === "loopback") {
        const schema = body.tools[0].function.parameters;
        const instruction =
          "Return one JSON object for " +
          s.name +
          " with fields " +
          schema.required.join(", ") +
          ".";
        return {
          id: s.id,
          provider: p.name,
          port: p.port!,
          request: {
            model,
            temperature: 0,
            stream: false,
            max_tokens: 160,
            messages: [{ role: "user", content: s.prompt + "\n" + instruction }],
            response_format: {
              type: "json_schema",
              json_schema: { name: s.name, strict: true, schema },
            },
          },
        };
      }
      return { id: s.id, provider: p.name, request: body };
    }),
  );
}
export type Job = ReturnType<typeof jobs>[number];
export async function collectOne(
  job: Job,
  run: Run,
  key: string,
  send: typeof fetch,
  timeout = 30000,
): Promise<Sample> {
  const { id, provider } = job;
  const start = performance.now();
  const time = () => Math.max(0.001, performance.now() - start);
  const signal = AbortSignal.timeout(timeout);
  let response: unknown;
  try {
    const local = job.port !== undefined;
    const target = local
      ? "http://127.0.0.1:" + job.port + "/v1/chat/completions"
      : "https://openrouter.ai/api/v1/chat/completions";
    const res = await send(target, {
      method: "POST",
      redirect: "error",
      signal,
      headers: {
        ...(local ? {} : { Authorization: "Bearer " + key }),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(job.request),
    });
    if (!res.ok) {
      if ([400, 401, 402, 403, 404, 429].includes(res.status))
        throw new Stop(
          "HTTP " + res.status + ". Check settings, access and limits before a new run.",
        );
      return { run, id, provider, ms: time(), response: null, error: "http" };
    }
    response = await res.json();
  } catch (err) {
    if (err instanceof Stop) throw err;
    const error = signal.aborted ? "timeout" : err instanceof SyntaxError ? "malformed" : "network";
    return { run, id, provider, ms: time(), response: null, error };
  }
  if (!object(response))
    return { run, id, provider, ms: time(), response: null, error: "malformed" };
  if (response.error) return { run, id, provider, ms: time(), response: { error: true } };
  if (
    ((job.port === undefined || response.provider !== undefined) &&
      response.provider !== provider) ||
    response.model !== job.request.model
  )
    throw new Stop("Provider or model mismatch. Refusing cross-route comparison.");
  // Retain the response fields needed to reproduce the score, never the request headers.
  const { model, usage, choices } = response;
  return {
    run,
    id,
    provider,
    ms: time(),
    response: {
      provider,
      model,
      usage,
      choices,
      ...(job.port ? { system_fingerprint: response.system_fingerprint } : {}),
    },
  };
}
class Stop extends Error {}
export function combine(a: unknown, b: unknown, currentHash: (p: Plan) => string): Capture {
  if (
    !object(a) ||
    !object(b) ||
    a.run !== "baseline" ||
    b.run !== "candidate" ||
    a.version !== version ||
    b.version !== version ||
    !Array.isArray(a.records) ||
    !Array.isArray(b.records)
  )
    throw Error("Expected baseline and candidate capture files.");
  const config = plan(a.plan);
  if (a.hash !== currentHash(config) || b.hash !== a.hash || currentHash(plan(b.plan)) !== b.hash)
    throw Error("Inputs changed between runs. Compare the same plan and suite.");
  for (const record of a.records)
    if (!object(record) || record.run !== a.run) throw Error("Mixed baseline run.");
  for (const record of b.records)
    if (!object(record) || record.run !== b.run) throw Error("Mixed candidate run.");
  const capture = {
    version,
    model: config.model,
    providers: config.endpoints.map((p) => p.name),
    origin: "recorded" as const,
    ...(config.transport ? { format: "structured" as const } : {}),
    records: [...a.records, ...b.records],
    plan: config,
    hash: a.hash,
    started: [a.started, b.started],
  };
  parse(capture);
  return capture;
}

export function catalog(p: Plan, body: unknown) {
  if (
    p.transport ||
    !object(body) ||
    !object(body.data) ||
    body.data.id !== p.model ||
    !Array.isArray(body.data.endpoints)
  )
    throw Error("Expected the hosted model's endpoint catalog.");
  const endpoints: unknown[] = body.data.endpoints;
  return p.endpoints.map((e) => {
    const x = endpoints.find((r) => object(r) && r.tag === e.slug && r.provider_name === e.name);
    if (!object(x)) throw Error("Endpoint identity unavailable: " + e.name);
    const params = Array.isArray(x.supported_parameters) ? x.supported_parameters : [];
    if (
      x.status !== 0 ||
      !["tools", "tool_choice", "temperature", "max_tokens"].every((k) => params.includes(k)) ||
      !object(x.supports_tool_choice) ||
      x.supports_tool_choice.function !== true
    )
      throw Error("Named tool selection unavailable: " + e.name);
    const price = (field: string) => {
      const value = object(x.pricing) ? x.pricing[field] : undefined;
      if (
        typeof value !== "string" ||
        !value.trim() ||
        !Number.isFinite(Number(value)) ||
        Number(value) < 0
      )
        throw Error("Missing token price.");
      return Number((Number(value) * 1e6).toPrecision(12));
    };
    return {
      ...e,
      inputUSDPerMillion: price("prompt"),
      outputUSDPerMillion: price("completion"),
      quantization: x.quantization,
    };
  });
}
