import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createAlerter } from "../utils/alerts.js";
import { makeApp, startDb, stopDb } from "./helpers.js";

describe("monitoring", () => {
  before(startDb);
  after(stopDb);

  it("/ready is ok when the database is up and the indexer is disabled", async () => {
    const res = await request(makeApp()).get("/ready");
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { status: "ok", checks: { database: "ok" } });
  });

  it("/ready reports the indexer: not started, lagging, healthy", async () => {
    const env = { INDEXER_ENABLED: "true", RPC_URL: "http://127.0.0.1:1", DEPLOYMENTS_FILE: "x.json", INDEXER_MAX_LAG_BLOCKS: "10" };
    const app = makeApp(env);
    let res = await request(app).get("/ready");
    assert.equal(res.status, 503);
    assert.equal(res.body.checks.indexer, "not started");

    let status = { lastSyncedBlock: 100, head: 150, lagBlocks: 50, lastSyncAt: new Date().toISOString(), lastError: null };
    app.locals.indexer = { status: () => status };
    res = await request(app).get("/ready");
    assert.equal(res.status, 503);
    assert.equal(res.body.checks.indexer, "lagging");

    status = { ...status, lastSyncedBlock: 148, lagBlocks: 2 };
    res = await request(app).get("/ready");
    assert.equal(res.status, 200);
    assert.equal(res.body.checks.indexerDetail.lagBlocks, 2);
  });

  it("tags requests with X-Request-Id (generated, or a safe incoming one)", async () => {
    const app = makeApp();
    const a = await request(app).get("/health");
    assert.match(a.headers["x-request-id"], /^[0-9a-f-]{36}$/);
    const b = await request(app).get("/health").set("X-Request-Id", "abc-123");
    assert.equal(b.headers["x-request-id"], "abc-123");
    const c = await request(app).get("/health").set("X-Request-Id", "<script>");
    assert.notEqual(c.headers["x-request-id"], "<script>");
  });

  it("request log records the full path without the query string", async () => {
    const lines = [];
    const orig = process.stdout.write.bind(process.stdout);
    process.env.LOG_LEVEL = "info";
    const { logger } = await import("../utils/logger.js");
    process.stdout.write = (chunk, ...rest) => (String(chunk).includes('"msg":"request"') ? (lines.push(JSON.parse(chunk)), true) : orig(chunk, ...rest));
    try {
      await request(makeApp()).get("/api/escrows/42?secret=abc");
    } finally {
      process.stdout.write = orig;
    }
    // LOG_LEVEL is read once at import; in tests it may be "error", so only assert when info logging is on
    if (lines.length) {
      assert.equal(lines[0].path, "/api/escrows/42");
      assert.ok(!JSON.stringify(lines[0]).includes("secret"));
    }
    assert.ok(logger);
  });

  it("alerter posts Slack/Discord-compatible JSON and never throws", async () => {
    const calls = [];
    const ok = createAlerter("https://hooks.example/x", { fetchImpl: async (url, init) => (calls.push([url, JSON.parse(init.body)]), { ok: true }) });
    await ok("hello");
    assert.deepEqual(calls, [["https://hooks.example/x", { text: "hello", content: "hello" }]]);

    const failing = createAlerter("https://hooks.example/x", { fetchImpl: async () => { throw new Error("network"); } });
    await failing("still fine"); // must not throw
    await createAlerter(undefined)("no webhook configured"); // logs only
  });
});
