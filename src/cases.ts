// Deterministic business tasks. Only the prompt and the tool are sent to a model.
export type Fields = Record<string, string | number>;
export type Spec = {
  id: string;
  group: string;
  prompt: string;
  name: string;
  expected: Fields;
  allowed: Record<string, string[]>;
};

function make(
  i: number,
  group: string,
  name: string,
  prompt: string,
  expected: Fields,
  allowed: Spec["allowed"] = {},
): Spec {
  return {
    id: name.slice(0, 3).toUpperCase() + "-" + String(i + 1).padStart(2, "0"),
    name,
    group,
    prompt,
    expected,
    allowed,
  };
}

function invoice(i: number): Spec {
  const sku = ["BX-107", "LT-052", "CT-331", "PK-204"][i % 4];
  const other = sku.slice(0, -2) + sku.at(-1) + sku.at(-2);
  const qty = [12, 7, 4, 9, 3][i % 5],
    price = [125, 310, 799][i % 3];
  const received = qty + [0, -1, 1, 0][Math.floor(i / 4)];
  const cents = price + (i >= 12 ? 10 : 0);
  const lines = [sku + " × " + received + " @ " + cents, other + " × " + qty + " @ " + price];
  if (i % 2) lines.reverse();
  return make(
    i,
    "Invoices",
    "reconcile",
    "Check only the ordered SKU. Report the billed quantity. Choose review if quantity or unit price differs. Prices are cents.\nOrder: " +
      sku +
      " × " +
      qty +
      " @ " +
      price +
      "\nInvoice: " +
      lines.join(", "),
    { sku, quantity: received, action: received === qty && cents === price ? "accept" : "review" },
    { action: ["accept", "review"] },
  );
}

function refund(i: number): Spec {
  const amount = 1100 + 73 * i,
    prior = i % 3 === 1 ? 250 : 0,
    days = [29, 30, 31, 3][i % 4];
  const final = i >= 12,
    shipping = 175;
  const eligible = days <= 30 && !final;
  return make(
    i,
    "Refunds",
    "refund",
    "Refund items returned within 30 days inclusive unless final sale. Exclude shipping and subtract prior refunds. If denied return zero. All amounts are cents.\nTotal paid " +
      (amount + shipping) +
      ", shipping " +
      shipping +
      ", already refunded " +
      prior +
      ".\nReturned on day " +
      days +
      ". Final sale: " +
      (final ? "yes" : "no") +
      ".",
    { decision: eligible ? "approve" : "deny", cents: eligible ? amount - prior : 0 },
    { decision: ["approve", "deny"] },
  );
}

function ticket(i: number): Spec {
  const payment = i % 2 === 0,
    outage = (i & 2) > 0,
    backup = (i & 4) > 0,
    major = i < 8;
  const team = outage ? "operations" : payment ? "billing" : "support";
  return make(
    i,
    "Support",
    "triage",
    "Route service outages to operations before considering payment issues. Route other payment issues to billing, otherwise use support. Set priority high only for an outage affecting 20 or more accounts with no workaround.\nPayment: " +
      (payment ? "yes" : "no") +
      ". Outage: " +
      (outage ? "yes" : "no") +
      ". Accounts: " +
      (major ? 20 : 19) +
      ". Workaround: " +
      (backup ? "yes" : "no") +
      ".",
    { team, priority: outage && major && !backup ? "high" : "normal" },
    { team: ["operations", "billing", "support"], priority: ["high", "normal"] },
  );
}

export const suite = [invoice, refund, ticket].flatMap((fn) =>
  Array.from({ length: 16 }, (_, i) => fn(i)),
);
export const groups = [...new Set(suite.map((s) => s.group))];
export const runs = ["baseline", "candidate"] as const;
export type Run = (typeof runs)[number];
export const version = "relay.v1";
export function request(s: Spec, model: string, slug: string) {
  const properties = Object.fromEntries(
    Object.keys(s.expected).map((k) => [
      k,
      typeof s.expected[k] === "number"
        ? { type: "integer", minimum: 0 }
        : s.allowed[k]
          ? { type: "string", enum: s.allowed[k] }
          : { type: "string" },
    ]),
  );
  return {
    model,
    provider: { only: [slug], allow_fallbacks: false, require_parameters: true },
    temperature: 0,
    max_tokens: 160,
    stream: false,
    messages: [{ role: "user", content: s.prompt }],
    tools: [
      {
        type: "function",
        function: {
          name: s.name,
          description: "Record the decision.",
          strict: true,
          parameters: {
            type: "object",
            properties,
            required: Object.keys(properties),
            additionalProperties: false,
          },
        },
      },
    ],
    tool_choice: { type: "function", function: { name: s.name } },
  };
}
