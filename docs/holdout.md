# When a better retry still makes the workflow worse

**Relay · December 15, 2026 · 48 new fictional scenarios, 144 prompts, 360 local calls**

Use deterministic decisions for these labeled records and send unsupported prose to review. This path completed 96 tasks with no observed errors. The guided policy returned 30 correct decisions, let 15 mistakes through and withheld 99.

## What changed when we added a retry?

| Policy | Correct | Wrong returned | Held | Coverage | Correct among returned | Model calls | Model p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| First answer | 74 | 70 | 0 | 100% | 51.4% | 144 | 793 ms |
| Guard only | 27 | 9 | 108 | 25.0% | 75.0% | 144 | 793 ms |
| Same prompt | 27 | 9 | 108 | 25.0% | 75.0% | 252 | 1,559 ms |
| Guided retry | 30 | 15 | 99 | 31.3% | 66.7% | 252 | 1,598 ms |
| Deterministic | 96 | 0 | 48 | 66.7% | 100% | 0 | — |

**Guard only** caught 61 of the first answer's 70 errors. It also withheld 47 correct first answers. Repeating the prompt changed no final decision in 108 retry attempts.

**The hint improved raw answers.** On the 108 paired retries, 54 guided answers matched the key versus 46 unchanged. Guidance fixed 15 and broke 7. The guard blocked 51 of the 54 correct guided answers. Only nine additional responses reached the caller compared with guard only. Three were correct, six were wrong.

| Workload | Extra correct with hint | Extra errors with hint | Example in Inspect holdout |
| --- | ---: | ---: | --- |
| Invoices | 0 | 5 | H-REC-11-original corrected the SKU to GV-590 but still asked for review on an exact match. |
| Refunds | 3 | 1 | H-REF-01-original reduced 4,200 cents to 3,400. The cap allowed the underpayment. The correct amount was 4,000. |
| Support | 0 | 0 | H-TRI-07-original sent a payment issue to support. The guard never triggered a retry. |

A returned invoice action of `review` can itself be wrong. A held result means the router returned no decision. No human reviews or business actions occurred.

## Layout was the bottleneck

Each cell gives correct / wrong returned / held on the same 48 scenarios.

| Format | First answer | Guard only | Guided retry | Deterministic |
| --- | ---: | ---: | ---: | ---: |
| Original layout | 27 / 21 / 0 | 27 / 9 / 12 | 30 / 15 / 3 | 48 / 0 / 0 |
| Rearranged labels | 24 / 24 / 0 | 0 / 0 / 48 | 0 / 0 / 48 | 48 / 0 / 0 |
| Prose | 23 / 25 / 0 | 0 / 0 / 48 | 0 / 0 / 48 | 0 / 0 / 48 |

The frozen guard looks for specific text patterns. It could not verify either changed format, regardless of the model output. In H-REF-13 the guided retry returned the correct 5,600 cents in the original and delimited versions. Only the original passed. A second model call cannot change the input the guard reads. **192 backup calls** across these two formats produced zero returned decisions.

The deterministic comparator parses the record after the instruction line using the known workflow and fixed business rules. It accepts a limited grammar of labels and separators and rejects unsupported text. It received the same prompt and task name as the guard, with no source record, scenario ID or expected values. It cannot interpret arbitrary instructions. Its 96 successes cover two presentations of 48 scenarios. Zero observed mistakes does not establish a zero error rate.

## Evidence and limits

The [protocol](holdout-plan.md), baseline, [fixture generator](../src/holdout.ts), [request lock](../examples/holdout-lock.json) and trial runner were frozen before inference. The 144 prompts were absent from the development set. The same author designed the cases and baseline, so these are synthetic stress tests with related examples, not an independent external benchmark. The formats were chosen to probe parser boundaries. Their proportions do not estimate a real workload.

The [capture](../examples/observations/holdout.jsonl) contains 144 shared Ollama responses and two llama.cpp attempts for each of 108 guard failures. The seeded order put each backup first 54 times. Each branch had what remained of three seconds after the shared first call. All 360 responses parsed. No deadlines expired. Call counts in the table describe each policy individually. Model p95 sums network and inference time along that path. Deterministic CPU time was not measured. The temporary server was stopped.

Both local engines used the [same Qwen weights and settings](experiment.md) as before. The model file SHA-256 was verified against the Ollama manifest. This was one pass. Caches, machine load and shared weights limit comparisons. No hosted requests were made.

Open **Inspect all prompts** in the release review to filter by format and workload or compare individual answers. Run `node holdout.mjs report` for offline verification and [see the run instructions](operations.md) for a new capture.

## Next experiment

Measure whether a model can extract verifiable facts from prose before applying deterministic business rules. Freeze extraction and validation before collecting fresh cases. Include ambiguous records and conflicting evidence. Compare correct completions at the same accepted-error ceiling. Keep this holdout for regression tests only.
