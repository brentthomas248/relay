import { test } from "node:test";
import assert from "node:assert/strict";
import { suite } from "../src/cases.ts";
import { deterministic } from "../src/deterministic.ts";

test("deterministic decisions match all development records from text alone", () => {
  for (const {name, prompt, expected} of suite)
    assert.deepEqual(deterministic(name, prompt), expected);
});

test("ambiguous, missing, malformed or unsupported records go to review", () => {
  const [a, b, c] = [suite[0], suite[16], suite[32]];
  for (const [spec, prompt] of [
    [a, a.prompt + ", BX-107 × 2 @ 125"],
    [a, a.prompt.replace("Order: BX", "Order: XY")],
    [b, b.prompt.replace("shipping 175", "shipping 9000")],
    [b, b.prompt.replace("Total paid", "Total spent")],
    [c, c.prompt + " Payment: yes."],
    [c, c.prompt.replace("20", "unknown").replace("Accounts: 20", "Accounts: no")],
    [c, "No record"],
  ]) assert.equal(deterministic(spec.name, prompt), null);
});
