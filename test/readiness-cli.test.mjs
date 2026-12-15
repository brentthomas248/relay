import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { suite } from "../src/cases.ts";

const read = (name) =>
  JSON.parse(readFileSync(new URL("../examples/" + name + ".json", import.meta.url)));
const config = read("openrouter");
const model = config.model;
// Replace fetch before importing the CLI. The child inherits no credential variables.
function exercise(scenario) {
  const fixtures = {
    scenario,
    config,
    suite,
    endpoints: read("catalog/before"),
    models: {
      data: [
        {
          id: model,
          pricing: { prompt: "0.0001", completion: "0.0001" },
          context_length: 10000,
          max_completion_tokens: 500,
          supported_parameters: ["tools"],
        },
      ],
    },
  };
  const program = `
 const {scenario,config,suite,endpoints,models}=${JSON.stringify(fixtures)};
 process.argv=["node","readiness.mjs","hosted"];
 process.env.OPENROUTER_API_KEY="synthetic";
 let calls=0;
 globalThis.fetch=async(url,options)=>{
   if(url.endsWith("/models"))return Response.json(models);
   if(url.endsWith("/endpoints"))return Response.json(endpoints);
   if(url.endsWith("/key"))return Response.json({data:{limit:scenario==="over"?6:5,limit_remaining:4-calls*0.0001,limit_reset:null}});
   if(!url.endsWith("/chat/completions"))throw Error("unknown route");
   calls++;
   const body=JSON.parse(options.body);
   if(body.provider.allow_fallbacks!==false || body.provider.only.length!==1 || !body.provider.require_parameters) throw Error("not pinned");
   const provider=config.endpoints.find(e=>e.slug===body.provider.only[0]).name;
   const task=suite.find(t=>t.prompt===body.messages[0].content);
   const usage={prompt_tokens:200,completion_tokens:17,total_tokens:217,cost:0.0001};
   if(scenario==="missing")delete usage.cost;
   const tool={type:"function",index:0,function:{name:task.name,arguments:JSON.stringify(task.expected)}};
   if(!body.stream)return Response.json({provider,usage,choices:[{finish_reason:"tool_calls",message:{tool_calls:[tool]}}]});
   const frames=[{provider,choices:[{delta:{tool_calls:[tool]},finish_reason:"tool_calls"}]},{choices:[],usage}];
   return new Response(frames.map(f=>"data: "+JSON.stringify(f)+"\\n\\n").join("")+"data: [DONE]\\n\\n",{headers:{"content-type":"text/event-stream"}});
 };
 process.on("exit",()=>console.error(calls));
 await import("./readiness.mjs");
 `;
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", program], {
    encoding: "utf8",
    env: {},
    cwd: new URL("../", import.meta.url),
  });
  assert.ok(child.stdout, child.stderr);
  assert.ok(!child.stdout.includes("synthetic"));
  return {
    report: JSON.parse(child.stdout),
    count: Number(child.stderr.trim()),
    exit: child.status,
  };
}
test("hosted path measures both pinned routes and replays without extra calls", () => {
  const { count, report, exit } = exercise("pass");
  assert.equal(exit, 0);
  assert.equal(count, 24);
  assert.equal(report.reconciliation.status, "matched");
  assert.equal(report.replay.length, 12);
  assert.ok(report.replay.every((r) => r.outcome === "pass" && r.selected === "Tenstorrent"));
  assert.ok(Math.abs(report.observedCost - 0.0024) < 1e-9);
});
test("over-limit key cannot reach inference", () => {
  const { count, exit } = exercise("over");
  assert.equal(exit, 2);
  assert.equal(count, 0);
});
test("no retries or follow up calls after a missing price", () => {
  const { count, exit } = exercise("missing");
  assert.equal(exit, 2);
  assert.equal(count, 1);
});
