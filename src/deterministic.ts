import type { Fields } from "./cases.ts";

// Parse only the record after the instruction line. Reject extra or repeated fields.
function labels(record: string, names: string[]) {
  const fields = new Map<string, string>();
  for (const part of record.replace(/\.$/, "").split(/[,;|.]\s*|\n/)) {
    const match = part.trim().match(/^([a-z ]+?)\s*(?:[:=]\s*|\s+)(yes|no|\d+)$/i);
    if (!match) return null;
    const key = match[1].toLowerCase();
    if (!names.includes(key) || fields.has(key)) return null;
    fields.set(key, match[2].toLowerCase());
  }
  return fields.size === names.length ? fields : null;
}

const natural = (n: number) => Number.isSafeInteger(n) && n >= 0;
function invoice(record: string) {
  const parts = record.match(/^order\s*[:=]\s*(.+?)\s*[;|\n]\s*invoice\s*[:=]\s*(.+)$/i);
  if (!parts) return null;
  const line = (s: string) => s.trim().match(/^([A-Z0-9-]+)\s*[×x]\s*(\d+)\s*@\s*(\d+)$/);
  const order = line(parts[1]);
  const lines = parts[2].split(/[,;|]/).map(line);
  if (!order || [order, ...lines].some((m) => !m || !natural(+m[2]) || !natural(+m[3])))
    return null;
  const matches = lines.filter((m) => m?.[1] === order[1]);
  const bill = matches[0];
  if (matches.length !== 1 || !bill) return null;
  const quantity = +bill[2];
  const action = quantity === +order[2] && +bill[3] === +order[3] ? "accept" : "review";
  return { sku: order[1], quantity, action };
}

export function deterministic(name: string, prompt: string): Fields | null {
  const split = prompt.indexOf("\n");
  if (split < 0) return null;
  const record = prompt.slice(split + 1).trim();
  if (name === "reconcile") return invoice(record);
  if (name === "refund") {
    const f = labels(record, ["total paid", "shipping", "already refunded", "returned on day", "final sale"]);
    if (!f || !["yes", "no"].includes(f.get("final sale")!)) return null;
    const paid = Number(f.get("total paid")), shipping = Number(f.get("shipping"));
    const prior = Number(f.get("already refunded")), days = Number(f.get("returned on day"));
    const cents = paid - shipping - prior;
    if (![paid, shipping, prior, days, cents].every(natural)) return null;
    if (days > 30 || f.get("final sale") === "yes") return { decision: "deny", cents: 0 };
    return { decision: "approve", cents };
  }
  if (name === "triage") {
    const f = labels(record, ["payment", "outage", "accounts", "workaround"]);
    if (!f || !natural(Number(f.get("accounts")))) return null;
    for (const key of ["payment", "outage", "workaround"])
      if (!["yes", "no"].includes(f.get(key)!)) return null;
    if (f.get("outage") === "no")
      return { team: f.get("payment") === "yes" ? "billing" : "support", priority: "normal" };
    const high = Number(f.get("accounts")) >= 20 && f.get("workaround") === "no";
    return { team: "operations", priority: high ? "high" : "normal" };
  }
  return null;
}
