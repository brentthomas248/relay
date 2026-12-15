import { readHoldout } from "./holdout-audit.mjs";
import { capture, freeze, verifyFreeze } from "./trial.mjs";
const [cmd,file,flag,limit,...extra] = process.argv.slice(2);
verifyFreeze();
if (!cmd) console.log(freeze);
else if (cmd === "capture" && file && flag === "--authorize-requests" && !extra.length)
  await capture(file,limit);
else if (cmd === "report" && !flag) {
  const { rows, ...summary } = await readHoldout(file);
  console.log(JSON.stringify(summary, null, 2));
} else throw Error("Use report [FILE] or capture FILE --authorize-requests " + freeze.maxRequests);
