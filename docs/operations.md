# Running Relay

Use Node 24.12+ or 26 in the source directory. All commands below use fresh output paths. Built-in cases contain fictional business data. Review the source and destination before substituting other data.

## Reproduce the measured comparison offline

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
pnpm test
mkdir -p artifacts/inbox
node cli.mjs pair examples/observations/baseline.json examples/observations/candidate.json --out artifacts/paired.json
node cli.mjs replay artifacts/paired.json --out artifacts/replayed.json
cp examples/observations/candidate.json examples/observations/round-*.json artifacts/inbox/
node monitor.mjs examples/observations/baseline.json artifacts/inbox artifacts/history.json
```

The monitor deliberately returns 2 for the observed latency alerts. A repeated scan with the same history does not duplicate observations. Open `dist/relay.html` and choose **Open workbench**. The main grid compares baseline and run 1. The monitor covers all three candidate runs. The retry study uses separate live passes. Exported reports include both replay and measured summaries for the bundled study.

## Collect real responses locally

Use trusted local servers that serve already installed weights without forwarding requests. The sample plan uses the [Ollama OpenAI-compatible endpoint](https://docs.ollama.com/api/openai-compatibility) on port 11434 and [llama.cpp](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) on port 18542. Both must expose the exact same model ID. For the original comparison the second server was started with the following settings, with GGUF pointing to the same local model layer.

```sh
llama-server -m "$GGUF" --alias qwen2.5-coder:7b --host 127.0.0.1 --port 18542 --jinja -c 4096 -np 1
```

In a second terminal, inspect the requests and run the comparison. Each capture sends exactly 96 requests on successful completion. Each conditional trial allows at most 96. Remove the authorization flag for a dry run. The local transport sends no bearer token and rejects redirects. Local labels come from the selected port. Verify the model file separately because an alias cannot prove identity.

```sh
mkdir -p artifacts/local/inbox
node cli.mjs plan examples/local.json --out artifacts/local/requests.json
node cli.mjs capture examples/local.json baseline --out artifacts/local/base.json --authorize-requests 96
node cli.mjs capture examples/local.json candidate --out artifacts/local/inbox/one.json --authorize-requests 96
node cli.mjs pair artifacts/local/base.json artifacts/local/inbox/one.json --out artifacts/local/paired.json
node cli.mjs route examples/local.json --out artifacts/local/same.json --retry same --authorize-requests 96
node cli.mjs route examples/local.json --out artifacts/local/guided.json --retry guided --authorize-requests 96
```

The route command processes the built-in tasks, makes at most one fallback call and never executes a business action. Options include `--primary`, `--backup`, `--workload Invoices`, `--guard rules`, `--guard schema` and `--deadline 3000` in ms. A single workload has a 32-call maximum. Malformed responses and explicit errors can trigger fallback. Identity mismatches and selected HTTP errors stop the run. Partial output remains marked incomplete. The grader uses answer keys only after routing. Guards can miss errors. The live deadline includes routing overhead, while reported latency sums observed request times.

## Continuous regression detection

Watch an inbox of completed candidate batches without making inference requests. Keep the baseline and state file outside the inbox. Use a temporary extension while writing, then rename to JSON.

```sh
node monitor.mjs artifacts/local/base.json artifacts/local/inbox artifacts/local/history.json --watch --seconds 5
```

For active local sampling, start the following foreground command instead. It makes a fresh batch immediately, then waits 900 seconds after each completed scan. It rejects hosted plans. Stop with Ctrl+C. No service, scheduler or external alerts are installed.

```sh
node monitor.mjs artifacts/local/base.json artifacts/local/inbox artifacts/local/history.json --watch --sample-local --seconds 900
```

Each run emits JSON observations with opened, active and recovered signals. Scan once without watch flags for CI. Exit codes are 0 clear, 1 invalid input, 2 active alerts and 3 no observations. A clear comparison can still have poor absolute accuracy. Use `node cli.mjs check` on the paired file for release acceptance.

The monitor checks each engine and workload against a frozen baseline. It flags drops over five percentage points in task or schema success, any availability loss, p95 increases above both 35% and 150 ms, cost per correct increases above 20%, and loss of previously known charges. A single crossing triggers an alert. The state uses content digests, timestamp ordering, an exclusive writer lock and atomic replacement. It retains history locally. Rotate large inboxes and archive state deliberately. After an abnormal exit, confirm the recorded lock PID has stopped before moving the stale lock. Replayed or malformed files never reset an incident. Plan changes require a fresh baseline and history.

## Hosted benchmarking

The [OpenRouter sample](../examples/openrouter.json) targets one hosted model across two FP8 routes. Verify the current [endpoint catalog](https://openrouter.ai/api/v1/models/qwen/qwen3-32b/endpoints) before any hosted experiment.

```sh
node cli.mjs preflight examples/openrouter.json
node cli.mjs plan examples/openrouter.json --out hosted-plan.json
node cli.mjs capture examples/openrouter.json baseline --out hosted-base.json
```

The first command fetches public metadata. The others stay offline. A live preflight exits 0 when the configured routes meet the metadata checks, 2 when a route is blocked and 1 on invalid input or a failed catalog fetch. Inspect the endpoint blockers before choosing a next step. The [launch review](launch-review.md) shows the dated catalog captures and offline replay. Hosted CLI runs with explicit authorization and a key repeat the live check before sending any inference. The CLI rejects saved catalogs on capture and route commands.

The preflight checks endpoint tags, provider names, status, parameters, named tool selection and token pricing. Advertised capabilities do not establish serving quality. Strict schema support must still be tested. Hosted capture and conditional routing use the same CLI as local collection with a hosted config, an environment key and explicit authorization. Inference can incur charges. A request count is not a dollar cap. Review pricing first. Detailed [collection and grading rules](protocol.md) cover scope and limitations.

## Frozen holdout

Run from the source directory. The first two commands are offline. The first checks the frozen source, fixture and request digests. The second verifies the captured order, requests, branch eligibility, recorded times, provider identities and deterministic output before recalculating exact grades and totals. The capture is evidence of one pass. File hashes detect drift and do not authenticate an inference server.

```sh
node holdout.mjs
node holdout.mjs report
```

With the two loopback engines and verified weights described above, collect a separate replication using a fresh output path. The maximum is 144 primaries and 288 backups. A partial file is rejected. Reusing these prompts measures repeatability only. Preserve the original lock and capture when designing a new experiment.

```sh
mkdir -p artifacts/local
node holdout.mjs capture artifacts/local/repeat.jsonl --authorize-requests 432
node holdout.mjs report artifacts/local/repeat.jsonl
```
