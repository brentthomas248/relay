# Release review · Relay 2.1

**December 15, 2026 · Brent Showalter · Independent engineering sample**

I would hold the guided retry policy. A correct answer from a model, a decision a router returns and an endpoint ready to test are three different things. Relay records each separately.

## Local routing decision

The [locked experiment](holdout-plan.md) used Ollama and llama.cpp with identical Qwen2.5-Coder 7B weights. Neither endpoint served as the answer key. Each of 144 prompts got a first answer. For the 108 that triggered a retry, I tested both the original prompt and a fixed hint under equal time limits. That gave 360 calls, with the first answer shared across the comparison.

| Decision on the same 144 prompts | Correct returned | Wrong returned | Held | p95 model time |
| --- | ---: | ---: | ---: | ---: |
| Apply the guard once | 27 | 9 | 108 | 793 ms |
| Repeat the prompt | 27 | 9 | 108 | 1,559 ms |
| Add a diagnostic hint | 30 | 15 | 99 | 1,598 ms |
| Parse the record deterministically | 96 | 0 | 48 | Unmeasured |

A hint made the raw answer correct on 54 retries, up from 46. The application withheld 51 of those 54 correct answers because its validator could not parse the reformatted input. Repeating inference cannot fix that parser. The policy also returned six additional wrong decisions, including five unnecessary invoice reviews. [Full findings and limitations](holdout.md)

**Reproduce the underpayment.** Open **Trace the refund**. For H-REF-01-original, the correct amount is 5,040 minus 240 minus 800, or 4,000 cents. The first and unchanged attempts both returned 4,200. The guard rejected them. The guided retry returned 3,400, which passed the upper bound. The bug belongs to the acceptance rule. No refund was issued.

**Reconsideration criteria.** Keep unknown formats in review. For supported refunds, calculate eligibility and exact cents from verified fields. Test one cent below, equal to and above the balance. Freeze the replacement before collecting fresh scenarios. Require zero wrong returns and increased coverage over the deterministic comparator on that new set. Measure p95 and the manual queue separately. These are proposed conditions for this example, not an assertion of deployment readiness.

## Hosted endpoint onboarding

Separately, the proposed OpenRouter comparison pins Qwen3 32B to two FP8 routes. The [earlier](../examples/catalog/before.json) and [later](../examples/catalog/after.json) files retain just the selected fields and routes from the [public endpoint catalog](https://openrouter.ai/api/v1/models/qwen/qwen3-32b/endpoints). Times come from the local capture files in UTC. Public metadata can change between checks.

| Route | 17:56 UTC status | 18:40 UTC status | Named function listed at both checks | Later input / output USD per million tokens |
| --- | ---: | ---: | --- | ---: |
| tenstorrent/fp8 | 0 | 0 | Yes | $0.14 / $0.40 |
| siliconflow/fp8 | 0 | -2 | Yes | $0.14 / $0.57 |

**Hold the paired run.** Relay requires status 0 on both routes. The older preflight combined status and named function support in one error. The new preflight reports both, lists each blocker and leaves the selected providers intact. A nonzero status alone cannot establish why the value changed or whether serving failed. No hosted inference, reported charges, availability measurements or provider outreach occurred.

Replay both observations without a key, network access or dependencies using Node 24.12+ or 26.

```sh
node cli.mjs preflight examples/openrouter.json --snapshot examples/catalog/before.json
node cli.mjs preflight examples/openrouter.json --snapshot examples/catalog/after.json
```

The first exits 0. The second prints the blocking status and exits 2. Use [operations](operations.md) for a fresh check. Saved snapshots cannot authorize inference.

## Launch playbook for this endpoint pair

| Phase | Owner and required evidence | Stop condition |
| --- | --- | --- |
| Scope | Integration engineer pins model, provider tags, named tool, JSON schema, request count and fallback behavior. Record the plan hash. | Endpoint identity or model revision is ambiguous. |
| Capacity and price | Provider contact confirms quota, concurrency, token pricing, retention policy and change window. Operator approves a spend ceiling. | Terms are unknown, the forecast exceeds budget or either route fails fresh preflight. |
| Canary | After authorization, send one fictional request per pinned route. Save provider, model, request ID, usage, finish reason and parsed arguments. | Unexpected routing, unsupported strict arguments, billing mismatch or missing proof. |
| Compare | Evaluation engineer checks paired task correctness, schema, availability, p95 and charges per correct task. Break down failures by workload and review failures with the provider. | A policy threshold fails, data are incomplete or a safety-critical decision is wrong. |
| Release | Release owner signs off on a limited traffic slice. Document scope, caveats, migration date and last known good route. | Without sign-off keep the candidate out of rotation. |
| Observe | Operator compares new batches against the fixed baseline. On breach, withdraw the candidate, return to the last verified route or hold for review, and verify recovery on fresh traffic. | Keep the incident open until clean comparable evidence and an owner decision support recovery. |

Only the public metadata checks ran for this hosted plan. The canary and release steps describe proposed operations. The CLI collects full suites and does not enforce dollar budgets, send canaries or manage production traffic.

**Draft provider question**
Could you confirm availability and any current routing restrictions for siliconflow/fp8 on qwen/qwen3-32b? On December 15 we observed status 0 at 17:56 UTC and -2 at 18:40 UTC. Both responses advertised named function selection. We paused the comparison before inference. Which readiness signal should we use before retesting?

**Release note**
Relay 2.1 adds offline catalog replay and differentiates blocked endpoints from malformed input. Hosted capture and conditional routing now refresh the public catalog after authorization and before any inference. A blocked route stops the run with exit 2. Automation consuming the preflight JSON should check the top-level `ok` flag and each endpoint's `blockers`. The local trial and its frozen source files are unchanged.
