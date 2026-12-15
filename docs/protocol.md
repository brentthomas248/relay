# Experiment protocol

See [operations](operations.md) for live local sampling, monitoring and the hosted catalog check.

## Test matrix

Each provider receives every case once in each of two runs. Invoices include visually similar item identifiers and independent price and quantity discrepancies. Refunds exercise inclusive date boundaries, prior credits, shipping and final sale. Support cases cover every combination of outage, payment, workaround and an account count of 19 or 20. All labels come from the rules in [cases.ts](../src/cases.ts). No LLM judge is involved.

The browser loads a complete pair in `relay.v1` format up to 12 MB. Generate an example with `node cli.mjs demo`. Each observation carries run, provider, case ID, elapsed milliseconds and either a response or an explicit transport error. A successful envelope must match the named model and provider. Rows can arrive in any order. Missing, duplicate and unknown case keys fail validation. A timeout requires an explicit record. An interrupted batch cannot pass as a complete test.

## Scoring

- **Availability** is the fraction of all attempts without a transport or provider error. A malformed tool call still counts as an available response.
- **Local structured output** requires one completed choice with a JSON object in message content and no tool call or refusal. It uses the same field validation as the hosted contract.
- **Hosted tool schema** requires one choice ending in tool calls, exactly one function call, the expected name and a JSON argument object matching the suite's required fields, types, allowed values and absence of extra fields. Numeric arguments must be nonnegative safe integers. The parser uses standard JSON semantics, including last value wins for repeated object keys.
- **Task success** additionally requires every value to match the answer key. Both rates use all attempts. Single-provider scores never include retries. The separate conditional experiment tracks all attempts. No tools are executed.
- **p95** uses nearest rank over end-to-end durations, including errors. The 16-case p95 is the maximum. Fast errors can make latency look good, so read it with availability and task success.
- **Throughput** uses the median of (completion tokens − 1) divided by seconds after the first token. Requires a measured first-token timestamp and at least two tokens. The non-streaming collector leaves this blank.
- **Cost per 1,000 correct** equals 1,000 × total reported spend / correct tasks. An unknown charge or zero correct tasks makes that ratio unavailable. Missing costs exclude cost-based routing. Latency-based routing can still select the endpoint.
- **Policy** applies inclusive minimum quality and maximum p95, requires at least one correct task, then minimizes cost per correct task or p95. Ties favor task success and then provider name. No qualifying provider means abstain. Schema mode changes admission only. Cost always uses correct tasks.
- **Change** equals 100 × (newly correct − newly wrong) / attempts, in percentage points. The paired table reports the exact two-sided McNemar test on discordant outcomes. The trace view shows Wilson 95% intervals for observed success. Related templates, a single draw, selection on candidate outcomes and multiple comparisons limit inference. The demo deliberately injects eight correlated failures. Its p-values carry no empirical claim.

## Collecting new observations

First inspect the plan offline. [The included plan](../examples/plan.json) contains placeholders. These commands perform no inference.

```sh
node cli.mjs plan examples/plan.json --out requests.json
node cli.mjs capture examples/plan.json baseline --out baseline.json
```

For a real experiment, create a local config with a fixed model ID, 2–8 distinct provider slugs and their exact response names. Confirm compatibility with [provider routing](https://openrouter.ai/docs/guides/routing/provider-selection) and [tool calling](https://openrouter.ai/docs/guides/features/tool-calling). Use providers that implement the same named tool, strict arguments and generation parameters. Avoid model aliases. Identity checks intentionally reject renamed or canonicalized values. A provider slug may cover multiple backends. Attribution stops at the reported provider.

The optional hosted inference mode can incur charges. It requires a locally configured `OPENROUTER_API_KEY` and an explicit `--authorize-requests N` on each capture command. N must equal 48 × provider count for one run. This limits attempts, **not dollars**. Review the request plan and pricing separately before authorizing either run. Credentials stay outside config and files. Raw response content may be sensitive. Inspect captures before sharing.

Use identical configs for `baseline` and `candidate`, separate output paths and a documented observation window or intervention. After collecting both files, create and check a local comparison.

```sh
node cli.mjs pair baseline.json candidate.json --out comparison.json
node cli.mjs check comparison.json --workload Invoices
```

Open **Import** and select the paired comparison. The CLI pairing step recalculates a SHA-256 digest of the ordered requests, suite version and answer keys. This detects changed inputs. It does not authenticate responses. Browser imports validate structure and identity, and trust the supplied provenance. Keep the two original captures for audit.

### Transport and limits

Requests use a single allowed provider, disabled fallbacks, required parameter support, zero temperature, a 160-token limit, non-streaming mode and a 30-second timeout. The first provider rotates by case. Collection runs sequentially. A model or provider mismatch, selected HTTP configuration, billing or rate errors, or three consecutive request errors stop the batch. A partial file may remain. Start over with a fresh filename. The loopback collector ran against real local engines. Hosted request handling was exercised with simulated completions and a live public catalog check.

### What would change a decision?

A provider can change while the model ID stays constant. Timing, caching, system load, quantization and sampling all confound causal attribution. Reproduce with multiple randomized blocks across times of day, record versions and interventions where available, add unseen customer-shaped tasks with permission and reserve a separate run to validate any proposed route. The baseline backtest freezes the selected route for a later run of the same cases. It does not test generalization to new cases. The workbench never changes production routing.
