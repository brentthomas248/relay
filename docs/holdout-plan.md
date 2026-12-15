# Frozen reliability protocol · December 15, 2026

Freeze before constructing new records. Preserve Relay 2's fallback.ts unchanged,
including every check, diagnostic and hint. Use examples/local.json, Ollama first,
llama.cpp second, rules guard, one retry maximum and a 3000 ms total budget per
path. Use the original weights and JSON settings. No adaptive tuning or exclusions.

Generate 16 fictional scenarios per workload with new values, including competing
invoice lines, policy boundaries and exceptions. Render each three ways with
the same instructions and answer key. Use original syntax, rearranged or
delimited labels, and prose. These are 48 matched scenarios and 144 prompts.
Exclude original prompts. Pin inputs and labels before inference, then shuffle
by SHA-256 of a fixed seed (relay-holdout-1) and prompt ID. Randomize branch
order separately by digest. Never send the case ID, label or first response.

Compare five paths on one shared actual first response per prompt.

1. Accept any valid, in-time first result.
2. Apply the frozen guard and hold failures without retry.
3. On guard failure, retry unchanged and recheck.
4. On the same failures, retry with Relay 2's hint and recheck.
5. Independently parse labeled records from the prompt and compute the action
   with deterministic.ts. Hold unsupported inputs. No model calls or answer keys.

Run both eligible backups serially, giving each the first attempt's remaining
budget without charging the other branch's time. Preserve the raw responses and
timing. Stop on identity failures or three consecutive request errors. Use the
same exact field grading for all methods after collection. Report correct,
incorrect returned, withheld, coverage, calls and model p95 by path. Separate
format and workload results. Inspect guard rejections of correct answers,
paired fixes and losses, and retry mistakes. A correct business decision of
review is different from withholding a response. Prefer more exact completions
at zero accepted errors. Expose tradeoffs when neither method dominates.
Treat this as a descriptive stress test, with no independence or production claim.
