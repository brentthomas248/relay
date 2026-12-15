# Provider readiness review

**Decision · Hold automated fallback.** Both engines accounted for every token in both modes. The retry still sent a payment ticket to the wrong team. Passing the protocol checks alone would have missed it.

## Hosted comparison · 24 calls through OpenRouter

I held the original 32B route pair. I then checked a different model, Qwen3 30B A3B Instruct 2507. Two FP8 routes passed. At 19:46 UTC I pinned each separately on six synthetic cases, first and fifth in each workload. I sent each case in both modes with the gateway’s fallback disabled. The [recorded evidence](../examples/readiness/hosted.json) includes provider attribution, input and output counts, mismatched fields, client timings, cost and a replay of the guard.

| Provider | Mode | Correct | Mean first output | Mean total | Output tokens/s | Reported USD |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Nebius | Standard | 3/6 | — | 723 ms | 26 | 0.00018320 |
| Nebius | Streaming | 3/6 | 518 ms | 950 ms | 20 | 0.00018440 |
| SiliconFlow | Standard | 4/6 | — | 1,275 ms | 13 | 0.00016515 |
| SiliconFlow | Streaming | 4/6 | 581 ms | 1,268 ms | 14 | 0.00016635 |

All 24 responses included consistent token totals. The reported costs sum to $0.00069910, excluding four setup and diagnostic calls. This is a small integration test with repeated prompts, no random sample and no control for network load. It does not establish a provider ranking.

**One rescue, two misses.** In each mode the first route got REC-05’s billed quantity wrong. The guard caught it, so the second route corrected the result within three seconds. On TRI-01 and TRI-05 both routes picked the wrong team. The primary passed validation and no fallback was triggered. I would add a required billing route for payments without outages before expanding the sample.

**Collector incident.** The first attempt stopped on a streaming trailer. A diagnostic request showed a second terminal choice carrying usage and no new content. A regression test reproduced the rejection. The parser now accepts that specific trailer while rejecting post-finish output. The 24 calls above are a complete fresh run following the fix.

## Reproduce the result

Run `node --test test/readiness*.test.mjs` with Node 24.12+ or 26. This audits the [local run](../examples/readiness/local.json) and [public listing](../examples/readiness/catalog.json) offline and tests the hosted collector against simulated gateway responses. No account is needed.

### What reached the caller

On December 15, 2026 I ran the original 48 fictional tasks through the same two [local engines and model weights](operations.md) in standard and streaming mode. These are 192 new responses on previously seen tasks, separate from the 884 responses in the original studies. A six-case pilot used for debugging is excluded. This comparison tests transport behavior and repeatability. It cannot establish generalization or hosted provider performance.

| Engine | Mode | Correct | Mean first output | Mean total | Output tokens/s |
| --- | --- | ---: | ---: | ---: | ---: |
| Ollama | Standard | 21/48 | — | 444 ms | 49 |
| Ollama | Streaming | 21/48 | 98 ms | 432 ms | 50 |
| llama.cpp | Standard | 23/48 | — | 509 ms | 52 |
| llama.cpp | Streaming | 23/48 | 121 ms | 487 ms | 54 |

All 96 matched engine/task pairs agreed on input counts, output counts and correctness classification across modes. Agreement does not imply identical output text. First output starts at request dispatch and ends at the first nonempty text or tool fragment. Role markers, heartbeats and reasoning are excluded. Throughput averages each request’s reported completion tokens divided by total wall time, including prompt processing. It is not a decoder speed measurement. The order of engines and modes alternates by task. Cache state and machine load are uncontrolled.

**Replay.** Start with Ollama and try llama.cpp only if the first call fails the rules within a shared three-second window. Each mode returned 22 correct decisions, 6 errors and 20 holds. Of 22 fallback attempts, one added a correct result and one added a wrong result. Both engines were measured independently. Replay adds the recorded times for selected attempts and makes no new calls. Local dollar cost is unknown.

**Trace TRI-05.** A payment ticket reported no outage. The first engine got both team and priority wrong. The fallback corrected priority but still missed the team. The guard rejected unsupported high priority and checked routing for outages, but never required billing for a payment issue without an outage. The wrong team reached the simulated caller in both modes. My next change would be a deterministic check for that branch followed by a fresh holdout. No real tickets were routed.

## What the gateway tells us

At 19:39 UTC the Qwen3-32B catalog listed named function selection for both routes. Tenstorrent FP8 showed status 0. SiliconFlow FP8 showed −2. The sample stopped before inference. This is a timestamped observation, not an outage diagnosis. The public model listing exposed no datacenter list. Request that evidence from the provider before making a residency claim.

**Provider follow-up draft**
Can you confirm whether siliconflow/fp8 was accepting named tool requests for qwen/qwen3-32b at 19:39 UTC on December 15? The listing still advertised named function support but reported status −2. We held the batch. Which regions and routing restrictions should we verify before retrying?

## Run a new comparison

- `node readiness.mjs inventory FILE MODEL` inspects a saved JSON model list offline. It expects a data array with unique id, string prompt and completion prices, positive context_length and max_completion_tokens (also recognized under top_provider), supported_parameters and a datacenters string array. Map a provider’s regional metadata into this shape before use. Missing fields identify evidence to request. This is a checklist inspired by [OpenRouter’s provider requirements](https://openrouter.ai/providers/apply), not a certification.
- `node readiness.mjs catalog` checks public model and endpoint listings without credentials. Exit 2 means hold. The public gateway need not expose datacenters for this synthetic comparison.
- `node readiness.mjs local` runs 192 structured JSON calls against the [two loopback servers](operations.md). Keep both servers local. Redirect stdout into a new file to preserve the report.
- **Billable** · `node readiness.mjs hosted` requires OPENROUTER_API_KEY on a dedicated key with a non-resetting lifetime limit of at most $5. Use existing credits only, no automatic recharge or BYOK. Never put credentials in a command argument or commit them. Check the current catalog first. If approved, the command sends 24 synthetic tool requests at most, covering cases 01 and 05 in each workload. These deliberately small probes are unsuitable for ranking.

For the recorded 30B plan use `node readiness.mjs catalog --30b` and, only if approved, `node readiness.mjs hosted --30b`. The default remains 32B. Use a single credential injection for the entire process. Key checks and reconciliation run inside that process.

The hosted path checks the key before each request and requires at least one cent of headroom. The remote key limit is the spending control. The client checks listed input and output rates against $1 and $2 per million tokens and bounds each response at 160 tokens. It pins one route at a time, disables gateway fallback, checks the returned provider name and stops on failed transport, attribution, accounting or tool contract. A matching name cannot prove the exact machine or routing tier. An interrupted call can still incur charges. Reconcile incomplete runs with provider activity before retrying. Reports omit prompts and raw responses.
