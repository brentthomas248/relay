import { createHash } from "node:crypto";
import { jobs } from "./src/collector.ts";
import { version, suite } from "./src/cases.ts";
export const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const hash = (p) => digest({ version, jobs: jobs(p), suite });
