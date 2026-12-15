import { test } from "node:test";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import assert from "node:assert/strict";
import { study } from "../study.mjs";
import { audit } from "../audit.mjs";
import { hash } from "../proof.mjs";
import { suite } from "../src/cases.ts";

test("published results reconcile to individual responses and cannot drift unnoticed", () => {
  const { history, measured } = study();
  assert.equal(history.length, 3);
  assert.deepEqual(
    measured.map((e) => e.summary.correct),
    [22, 33],
  );
  assert.deepEqual(
    measured.map((e) => e.summary.escaped),
    [6, 9],
  );
  assert.deepEqual(
    measured.map((e) => e.summary.abstained),
    [20, 6],
  );
  measured[0].summary.correct++;
  assert.throws(() => audit(measured[0]));
});
test(
  "sample-local issues only loopback requests, publishes one batch and stops cleanly",
  { timeout: 15000 },
  async (t) => {
    const tmp = mkdtempSync(join(tmpdir(), "relay-cycle-"));
    const base = JSON.parse(readFileSync("examples/observations/baseline.json"));
    base.started = "2020-01-01T00:00:00Z";
    let count = 0;
    const servers = [];
    t.after(() => {
      for (const s of servers) s.close();
      rmSync(tmp, { recursive: true });
    });
    for (const endpoint of base.plan.endpoints) {
      const server = createServer(async (req, res) => {
        const parts = [];
        for await (const x of req) parts.push(x);
        const payload = JSON.parse(Buffer.concat(parts));
        assert.equal(req.headers.authorization, undefined);
        assert.equal(req.url, "/v1/chat/completions");
        const spec = suite.find((x) => payload.messages[0].content.startsWith(x.prompt));
        count++;
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            model: base.plan.model,
            choices: [
              { finish_reason: "stop", message: { content: JSON.stringify(spec.expected) } },
            ],
          }),
        );
      });
      servers.push(server);
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      endpoint.port = server.address().port;
    }
    base.hash = hash(base.plan);
    const baseline = join(tmp, "baseline.json"),
      state = join(tmp, "history.json");
    writeFileSync(baseline, JSON.stringify(base));
    const proc = spawn(
      process.execPath,
      [
        "monitor.mjs",
        baseline,
        join(tmp, "inbox"),
        state,
        "--watch",
        "--sample-local",
        "--seconds",
        "60",
      ],
      { env: {} },
    );
    t.after(() => {
      if (proc.exitCode === null) proc.kill();
    });
    let text = "",
      error = "";
    proc.stdout.on("data", (b) => {
      text += b;
      if (text.includes('"checked":1')) proc.kill("SIGTERM");
    });
    proc.stderr.on("data", (b) => {
      error += b;
    });
    const [code] = await once(proc, "exit");
    assert.equal(code, 0, error);
    assert.equal(count, 96);
    assert.equal(JSON.parse(readFileSync(state)).history.length, 1);
  },
);
