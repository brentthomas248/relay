# Relay · Provider evaluation and launch review

**Should a second model call decide a refund?** In one test the first answer was $42. A guided retry returned $34 and passed validation. The buyer was owed $40. Relay shows what the model returned, what the router accepted and how to reproduce the difference.

**[Try the live demo](https://brentthomas248.github.io/relay/)** · [Read the launch playbook](docs/launch-review.md) · [Reproduce the results](#reproduce)

The demo replays recorded responses in your browser. No account or API key is needed.

[Provider readiness report](docs/readiness.md) · I pinned two Qwen3 30B routes through OpenRouter and measured 24 calls. A fallback fixed an invoice quantity. Both routes sent two payment tickets to the wrong team. [Inspect the recorded calls](examples/readiness/hosted.json).

## A two-minute review

1. **Trace the refund** shows the failed check and the accepted underpayment. **Inspect all prompts** filters the five policies by workload and format.
2. **Compare catalog snapshots** replays a separate OpenRouter onboarding check. One route's status changed while named function support remained listed. The CLI blocked the pair before inference.
3. **Open workbench** explores individual responses, fallback choices, latency regressions and exports. **Launch review** returns to the decision.

## Check the evidence offline

With Node 24.12+ or 26, run these from the source directory. The last command intentionally exits 2.

```sh
node holdout.mjs report
node cli.mjs preflight examples/openrouter.json --snapshot examples/catalog/before.json
node cli.mjs preflight examples/openrouter.json --snapshot examples/catalog/after.json
```

The original local experiments recorded **884 responses** using the same Qwen2.5-Coder 7B weights through Ollama and llama.cpp. The Qwen3 32B catalog hold and the Qwen3 30B hosted run are separate from those experiments.

## Frozen retry study

Open **Inspect all prompts** to compare five policies on 144 new prompts. The deterministic baseline returned 96 correct decisions and zero errors. It withheld all 48 prose inputs. Guided retries added three correct decisions and six accepted errors over the guard alone. These 360 new calls are separate from the original 524. [Read the results](docs/holdout.md) or run `node holdout.mjs report` offline.

## Original experiment

1. In the workbench, open **Compare actual retries**. REC-05 shows two engines getting a billed quantity wrong. A guided retry fixes it. Switch to REC-01 to see a partial fix still produce the wrong decision.
2. Open **Cost of mistakes**. Moving from identical to guided retries raises exact success from 22 to 33 out of 48. It also lets three more errors through. Move the slider to compare that risk with manual review.
3. In **Fallback**, switch between business rules and schema checking. Inspect a case to trace the selected provider or see why both attempts were withheld.
4. In **Regressions**, select a highlighted reading to see which threshold it crossed. Compare overall and workload-specific p95 across repeated observations.

[Read the experiment](docs/experiment.md) · [Collect responses and run the monitor](docs/operations.md) · [Review raw observations](examples/observations/)

## Synthetic incident walkthrough

Choose **Synthetic demo** for a separate, controlled regression involving four fictional providers. Timing and charges in this mode are simulated.

1. Start with **Cobalt / REC-01**. Two invoice lines have the same price and quantity. The order says `BX-107`. The returned call identifies `BX-170`. The call is well formed and the reconciliation would touch the wrong item.
2. Click **View trace** to compare the baseline with the candidate. Then try **Test edit**. Correct the SKU and score it. The original evidence and the routing decision stay intact.
3. Change **Quality check** to **Schema only**. Cobalt qualifies at 47 of 48. Switch back to **Task success**. Eight calls contain wrong values, bringing the total to 39 of 48. At 90% minimum quality and 1,200 ms p95, Juniper wins on cost per correct task.
4. Look at **Would the baseline routes still work?** For each workload Relay chooses on the baseline, freezes the choice, then scores it on the candidate. Cobalt drops from 16/16 to 8/16 on invoices. It holds at 15/16 on refunds and 16/16 on support. Only invoices need a route change under this policy.
5. Raise minimum quality to 100%. The only perfect endpoint exceeds the latency limit. The policy abstains. Reset and choose **Export → Provider handoff** to get a plain-text reproduction for the selected case with both observations, affected IDs and workload impact. Review the validated arguments before sharing. Decision reports, CSVs and full replay files are also available.

This is a fault-injection experiment. The valuable result is a reproducible distinction between a well-formed call and a correct business action. **No real provider is ranked by this demo.**

## Reproduce

Node 24.12+ or 26 and pnpm 11. The browser artifact bundles everything. The CLI uses only Node and the same TypeScript scorer.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
pnpm test
node cli.mjs demo --out paired.json
node cli.mjs check paired.json
node cli.mjs check paired.json --endpoint Cobalt --floor 80
```

Open `dist/relay.html`. These commands exercise the synthetic fixture. The first check selects Juniper and exits 0. The second deliberately exits 2. Cobalt clears the relaxed floor but exceeds the maximum allowed drop of five percentage points. Invalid input exits 1. Existing output files are protected from overwrite.

The browser explores routing. The CLI checks a proposed release. It uses candidate task success, ranks hosted responses by cost and local responses by latency, then checks the selected endpoint for regression. A failed regression check stops the release. It does not silently substitute a different endpoint. Use `--workload Invoices`, `--floor 90`, `--limit 1200` (ms), `--max-drop 5` (percentage points) or `--endpoint NAME` to scope that check.

PDF export and optional UI verification use Python 3.10+ with Playwright and Chromium installed. Run `python3 test/browser_check.py` after building. It exercises the local file offline, prints the release review to `dist/relay-release-review.pdf` and saves screenshots and sample exports under `artifacts/`.

## Design

| File | Responsibility |
| --- | --- |
| [preflight.ts](src/preflight.ts) | Checks route identity, status, parameters, function selection and prices independently. |
| [review.ts](src/review.ts) | Prints and displays the launch decision based on the pinned evidence. |
| [holdout-audit.mjs](holdout-audit.mjs) | Replays the decision tree and grades the 360 recorded holdout calls. |
| [fallback.ts](src/fallback.ts) | Input-derived checks, deadline, two-attempt execution and counterfactual replay. |
| [monitor.mjs](monitor.mjs) | Watches incoming batches, tracks incidents and optionally samples loopback engines. |
| [signals.ts](src/signals.ts) | Shared quality, availability, cost and latency thresholds. |
| [audit.mjs](audit.mjs) | Recomputes bundled conditional outcomes from stored responses at build time. |
| [cases.ts](src/cases.ts) | 48 deterministic invoice, refund and support decisions. Generates prompts, schemas and separate answer keys. |
| [demo.ts](src/demo.ts) | Seeded fixture with transposed SKUs, missing fields, one request failure and variable latency. |
| [engine.ts](src/engine.ts) | Untrusted input validation, exact-value grading, matched statistics and routing. |
| [routing.ts](src/routing.ts) | Baseline selections evaluated on the next run, independent of candidate suggestions. |
| [collector.ts](src/collector.ts) | Optional provider-pinned collection and plan consistency checks. |
| [handoff.ts](src/handoff.ts) | Produces a case-level handoff without copying the full response envelope. |
| [lab.ts](src/lab.ts) | Scores hypothetical arguments in isolation. Never executes the tool. |
| [app.ts](src/app.ts) | In-browser inspection, filters, local import, reports and exports. |

See [the experiment protocol](docs/protocol.md) for collection, assumptions, failure handling and limits. This is an independent project by Brent Showalter. The engineering question was inspired by [OpenRouter’s discussion of tool calling and provider routing](https://openrouter.ai/blog/announcements/auto-exacto/).
