# Provider workbench • December 15, 2026

Independent evaluation project. All built-in tasks are fictional.

## Decisions

1. Pin the same model, tool, prompt and workload across endpoints. Generate deterministic fictional data with seed 73 and permit paired capture imports. No network or paid runs by default.
2. Verify exact outcomes separately from JSON and schema validation. Count timeouts, account for spend on failed tasks and explain every exclusion. Use case-matched comparisons.
3. Build a portable HTML artifact, a reproducible CLI and a small source-only handoff. Check unit, malformed-input, offline capture, browser, keyboard and mobile behavior.

## Interface

Use ink #172439, paper #F6F8FB, teal #087A70, coral #D05144, amber #C58722 and indigo #4949B8. Use system sans for text and monospace for values. A generic grid of averages would hide the characteristic failure pattern. Lead with a selectable case matrix attached to a trace reader. Keep comparable numbers aligned.

    navigation                         evidence controls
    workload and run selectors         replay
    case matrix                        selected trace
    policy controls and ranked endpoints
    paired change analysis

Review against a first-time visitor's questions. Which route is cheapest, what broke, how can I verify it and when should we abstain?

## Verification

- `pnpm build` type-checks and bundles the offline file. `pnpm test` passed 35 tests against the scorer, collector, CLI, policy and handoff.
- `python3 test/browser_check.py` exercised local Chromium at 1,440, 1,024, 768, 390 and 320 pixels. It checked trace edits, keyboard selection, routing, abstention, backtest drill-down, four export formats and valid and incomplete imports. No HTTP requests or page errors were observed.
- Simulated responses cover collection failures. Real API compatibility, latency, cost and provider quality remain unverified. A separate authorized run with fresh inputs is the next experiment.
