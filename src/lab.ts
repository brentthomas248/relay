import { grade, object } from "./engine.ts";
import type { Row } from "./engine.ts";

export function argsOf(row: Row): string {
  const x = row.response;
  if (!object(x) || !Array.isArray(x.choices)) return "{}";
  const args =
    x.choices[0]?.message?.tool_calls?.[0]?.function?.arguments ?? x.choices[0]?.message?.content;
  return typeof args === "string" ? args : "{}";
}

// This is deliberately a new call. A corrected answer must never change the capture.
export function probe(row: Row, text: string) {
  const call = { type: "function", function: { name: row.spec.name, arguments: text } };
  return grade(row.spec, {
    choices: [{ finish_reason: "tool_calls", message: { tool_calls: [call] } }],
  });
}
