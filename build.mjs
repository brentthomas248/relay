import { readHoldout } from "./holdout-audit.mjs";
import { deepStrictEqual as equal } from "node:assert/strict";
import { plan } from "./src/collector.ts";
import { preflight } from "./src/preflight.ts";
import { study } from "./study.mjs";
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const read = (name) => readFileSync("src/" + name, "utf8");
const example = name => JSON.parse(readFileSync("examples/" + name + ".json", "utf8"));
const hosted = plan(example("openrouter"));
const catalogs = ["before", "after"].map(name => preflight(hosted, example("catalog/" + name)));
const holdout = await readHoldout();
// The case study is about this specific evidence. Do not silently retell it with new inputs.
equal(holdout.evidence, "f5ac5af0fd0d693d90f91ca70c94a9329eca9c71e5fecadd73c0580ec8c32f74");
equal(catalogs.map(c => c.endpoints.map(e => [e.name, e.status, e.namedFunction, e.ok])), [
  [["Tenstorrent", 0, true, true], ["SiliconFlow", 0, true, true]],
  [["Tenstorrent", 0, true, true], ["SiliconFlow", -2, true, false]],
]);
const {summary, observedCost, rows} = example("readiness/hosted");
equal(rows.length,24);
equal(summary.map(s=>[s.provider,s.stream,s.correct,s.n]),[
  ["Nebius",false,3,6],["Nebius",true,3,6],["SiliconFlow",false,4,6],["SiliconFlow",true,4,6],
]);
const script = await build({
  entryPoints: ["src/app.ts"],
  bundle: true,
  define: {
    __CATALOG__: JSON.stringify(catalogs),
    __HOSTED__: JSON.stringify({summary, observedCost}),
    __HOLDOUT__: JSON.stringify(holdout.rows),
    __STUDY__: JSON.stringify(study()),
  },
  write: false,
  target: "es2022",
  minify: true,
});
const html = read("index.html")
  .replace("/*STYLE*/", () => read("style.css") + "\n" + read("review.css"))
  .replace("/*SCRIPT*/", () => script.outputFiles[0].text.replace(/<\/script/gi, "<\\/script"));
mkdirSync("dist", { recursive: true });
writeFileSync("dist/relay.html", html);
