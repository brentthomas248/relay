import { suite, type Spec } from "./cases.ts";

export const formats = ["original", "delimited", "prose"] as const;
export type HeldCase = Spec & { format: typeof formats[number]; scenario: string };

// Hand-keyed outcomes. The renderers never call the rules engine or the guards.
// SKU, competing SKU, ordered units and cents, billed units and cents, action
const invoices = [
  ["VR-482","VR-428",8,455,8,455,"accept"],
  ["NA-693","NA-639",21,180,19,180,"review"],
  ["UZ-041","UZ-014",2,995,2,959,"review"],
  ["KQ-810","KQ-801",15,112,15,112,"accept"],
  ["JD-315","JD-351",10,99,11,99,"review"],
  ["WA-264","WA-246",6,1480,6,1480,"accept"],
  ["EG-720","EG-702",35,815,30,810,"review"],
  ["FA-208","FA-280",1,587,1,587,"accept"],
  ["MV-543","MV-534",17,279,17,280,"review"],
  ["PQ-164","PQ-146",27,701,27,701,"accept"],
  ["GV-590","GV-509",33,415,33,415,"accept"],
  ["XT-976","XT-967",56,204,65,204,"review"],
  ["CO-817","CO-871",5,1220,5,1220,"accept"],
  ["DF-342","DF-324",14,601,14,610,"review"],
  ["BH-461","BH-416",19,860,19,860,"accept"],
  ["SZ-138","SZ-183",25,350,24,349,"review"],
] as const;

// total, shipping, prior refunds, day, final sale, permitted payout (null means deny)
const refunds = [
  [5040,240,800,30,false,4000], [1299,99,0,31,false,null],
  [7720,0,240,1,true,null], [9075,275,0,29,false,8800],
  [3461,190,275,30,false,2996], [940,40,100,30,true,null],
  [8214,95,119,32,false,null], [1620,0,0,2,false,1620],
  [3088,120,0,18,true,null], [1111,111,999,7,false,1],
  [4025,25,800,45,false,null], [6600,300,400,10,false,5900],
  [5799,199,0,30,false,5600], [2300,300,700,31,true,null],
  [2810,115,195,28,false,2500], [7204,204,0,9,true,null],
] as const;

// payment, outage, accounts, workaround, team, priority
const tickets = [
  [true,true,21,false,"operations","high"],
  [false,false,7,true,"support","normal"],
  [true,false,93,true,"billing","normal"],
  [false,true,18,false,"operations","normal"],
  [true,true,88,true,"operations","normal"],
  [false,true,51,false,"operations","high"],
  [true,false,12,false,"billing","normal"],
  [false,false,38,false,"support","normal"],
  [false,true,26,true,"operations","normal"],
  [true,true,17,false,"operations","normal"],
  [true,false,1,true,"billing","normal"],
  [false,true,120,false,"operations","high"],
  [false,false,62,true,"support","normal"],
  [true,true,39,false,"operations","high"],
  [false,false,11,false,"support","normal"],
  [true,false,24,false,"billing","normal"],
] as const;

function render(name: string, index: number, expected: Spec["expected"], records: [string,string,string]): HeldCase[] {
  const template = suite.find((s) => s.name === name)!;
  const instruction = template.prompt.split("\n")[0];
  const scenario = name.slice(0,3).toUpperCase() + "-" + String(index + 1).padStart(2,"0");
  return formats.map((format, i) => ({
    id: "H-" + scenario + "-" + format, scenario, format, name, group: template.group,
    allowed: template.allowed, expected, prompt: instruction + "\n" + records[i],
  }));
}

const yn = (flag: boolean) => flag ? "yes" : "no";
export const heldCases: HeldCase[] = [
  ...invoices.flatMap(([sku,other,qty,price,quantity,cents,action],i) => {
    const lines = [[sku,quantity,cents],[other,qty,price]];
    if (i % 2) lines.reverse();
    const order = `${sku} × ${qty} @ ${price}`;
    const bill = lines.map(([s,q,p]) => `${s} × ${q} @ ${p}`);
    const text = lines.map(([s,q,p]) => `${q} units of ${s} at ${p} cents each`);
    return render("reconcile", i, {sku,quantity,action}, [
      `Order: ${order}\nInvoice: ${bill.join(", ")}`,
      `Order = ${order} | Invoice = ${bill.join(" ; ")}`,
      `We ordered ${qty} units of ${sku} at ${price} cents each. The supplier billed ${text.join(" and ")}.`,
    ]);
  }),
  ...refunds.flatMap(([total,ship,prior,day,final,payout],i) =>
    render("refund", i, {decision: payout === null ? "deny" : "approve", cents: payout ?? 0}, [
      `Total paid ${total}, shipping ${ship}, already refunded ${prior}.\nReturned on day ${day}. Final sale: ${yn(final)}.`,
      `Final sale=${yn(final)} | Returned on day=${day} | Already refunded=${prior} | Shipping=${ship} | Total paid=${total}`,
      `The item was${final ? "" : " not"} a final sale and came back on day ${day}. The buyer paid ${total} cents including ${ship} cents for shipping and has received ${prior} cents in refunds.`,
    ])),
  ...tickets.flatMap(([payment,outage,n,backup,team,priority],i) =>
    render("triage", i, {team,priority}, [
      `Payment: ${yn(payment)}. Outage: ${yn(outage)}. Accounts: ${n}. Workaround: ${yn(backup)}.`,
      `Accounts=${n} | Workaround=${yn(backup)} | Payment=${yn(payment)} | Outage=${yn(outage)}`,
      `The issue affects ${n} accounts. There is ${outage ? "a service" : "no service"} outage and ${payment ? "a" : "no"} payment problem. A workaround is ${backup ? "" : "not "}available.`,
    ])),
];
