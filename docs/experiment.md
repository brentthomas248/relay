# A retry that improved accuracy and let more mistakes through

**Brent Showalter · Relay 2 · December 15, 2026**

The same order contained two similar identifiers, BX-107 and BX-170. Both serving engines returned well-formed JSON and selected the wrong item. A second opinion can repeat the first mistake when the engines share a model.

## What happened

I compared two retry strategies across 48 fictional invoice, refund and support tasks. Ollama answered first. When an observable check failed, llama.cpp received either the same prompt or an extra instruction describing the failed check. The second engine never received the first response or the answer key.

| Measured path | Calls | Correct | Wrong and accepted | Held for review |
| --- | ---: | ---: | ---: | ---: |
| Accept the first response | 48 | 21 | 27 | 0 |
| Retry with the same prompt | 70 | 22 | 6 | 20 |
| Retry with a targeted hint | 70 | 33 | 9 | 6 |

The first row describes the first attempts in the conditional experiment. Both retry runs made 22 additional calls with a 3-second total deadline per task. The extra instruction increased correct outcomes by 11 over repeating the prompt. It also traded 14 reviews for three more accepted errors. A human review cost of one unit gives a break-even error cost of 14/3, assuming reviews resolve every case and ignoring inference and waiting costs. At five units per accepted error, reviewing all 48 would cost less than either retry method on this sample.

## Two traces worth opening

- **REC-05.** Three units were ordered. The matching invoice line billed two. Both engines initially returned one. Reminding the fallback to copy the billed quantity from the matching line produced two and a correct review decision.
- **REC-01.** A guided retry fixed the transposed identifier but still chose review when the correct action was accept. The guard checks the identifier, billed quantity and unsafe approvals. A needless review can pass those checks. Here, a wrong accepted response means the router returned an incorrect business decision. A held response means the router withheld a result.

In the dashboard, open **Compare actual retries** and switch between the two IDs. The separate fallback simulator estimates unmodified retries from previously collected observations.

## Where the gains came from

| Workload | First correct | Same prompt | Guided retry | Guided errors accepted | Guided held |
| --- | ---: | ---: | ---: | ---: | ---: |
| Invoices | 6 | 7 | 12 | 4 | 0 |
| Refunds | 7 | 7 | 13 | 3 | 0 |
| Support | 8 | 8 | 8 | 2 | 6 |

The support workload gained no correct outcomes. Applying the same retry policy everywhere would be hard to justify. For these fully specified tasks, a rules engine is also a strong baseline. Before deploying anything, test on held-out formats, compare against deterministic extraction, and measure human review time and the consequences of a mistake.

## How to interpret the measurements

The experiment used Qwen2.5-Coder 7B with the same local weights on Ollama 0.40.11 and llama.cpp build 9430 (d48a56eff). The GGUF was the model layer referenced by the local Ollama manifest, SHA-256 identifier `60e05f2100071479f596b964f89f510f057ce397ea22f2833a0cfe029bfc2463`. The engines used their own templates and caches. The trial used temperature zero, non-streaming structured JSON, 160 output tokens and serial requests. Small preliminary tool-call probes returned text, so the scored experiment required JSON-schema output. No external provider inference was used.

Four full passes of 96 requests and two conditional passes of 70 produced **524 recorded responses**. Setup probes are excluded. All 48 responses per engine in the first candidate run validated against the schema. Only 21 on Ollama and 23 on llama.cpp matched every required value. Those totals persisted through the next two passes.

| Local p95 in ms | Baseline | Run 1 | Run 2 | Run 3 |
| --- | ---: | ---: | ---: | ---: |
| Ollama | 617 | 629 | 707 | 698 |
| llama.cpp | 454 | 627 | 898 | 750 |

The monitor flagged overall llama.cpp latency across all three comparisons. The runs shared a laptop with other work. The timing evidence cannot isolate engine, load, thermal or cache effects. The 16-case workload p95 is the maximum. No conclusions about hosted provider performance follow from this study.

The hints were designed after looking at failures. This is an exploratory engineering experiment on repeated cases. Independent evaluation requires new inputs, randomized run order and a frozen policy. All input examples were generated for Relay.
