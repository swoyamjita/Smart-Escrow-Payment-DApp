import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import User from "../models/User.js";
import { makeApp, registerUser, resetDb, startDb, stopDb } from "./helpers.js";

describe("auth & API hardening", () => {
  let app;
  before(async () => {
    await startDb();
    app = makeApp();
  });
  after(stopDb);
  beforeEach(resetDb);

  it("register never returns the password hash", async () => {
    const res = await request(app).post("/api/auth/register").send({ username: "alice", password: "correct-horse-battery" });
    assert.equal(res.status, 201);
    assert.equal(res.body.user.password, undefined);
    assert.equal(res.body.user.tokenVersion, undefined);
    assert.ok(res.body.token);
    const stored = await User.findOne({ username: "alice" }).select("+password");
    assert.match(stored.password, /^\$2[aby]\$12\$/);
  });

  it("login never returns the password hash", async () => {
    await registerUser(app, "alice");
    const res = await request(app).post("/api/auth/login").send({ username: "alice", password: "correct-horse-battery" });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.password, undefined);
  });

  it("cannot self-assign admin", async () => {
    const res = await request(app).post("/api/auth/register").send({ username: "eve", password: "correct-horse-battery", role: "admin" });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, "BAD_REQUEST");
  });

  it("ignores injected fields (mass assignment)", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ username: "mallory", password: "correct-horse-battery", walletAddress: "0xdead", tokenVersion: 99, _id: "000000000000000000000000" });
    assert.equal(res.status, 201);
    const u = await User.findOne({ username: "mallory" }).select("+tokenVersion");
    assert.equal(u.walletAddress, undefined);
    assert.equal(u.tokenVersion, 0);
    assert.notEqual(String(u._id), "000000000000000000000000");
  });

  it("duplicate username -> 409 JSON, no stack trace", async () => {
    await registerUser(app, "alice");
    const res = await request(app).post("/api/auth/register").send({ username: "Alice", password: "correct-horse-battery" });
    assert.equal(res.status, 409);
    assert.deepEqual(res.body, { error: { code: "CONFLICT", message: "Already exists" } });
  });

  it("missing / malformed bodies -> 400 JSON", async () => {
    const a = await request(app).post("/api/auth/login");
    assert.equal(a.status, 400);
    assert.equal(a.body.error.code, "BAD_REQUEST");
    const b = await request(app).post("/api/auth/login").set("Content-Type", "application/json").send("{bad json");
    assert.equal(b.status, 400);
    assert.equal(b.body.error.code, "INVALID_JSON");
    assert.ok(!JSON.stringify(a.body).includes("at "), "no stack trace");
  });

  it("rejects NoSQL operator injection", async () => {
    await registerUser(app, "alice");
    const res = await request(app).post("/api/auth/login").send({ username: { $ne: null }, password: "correct-horse-battery" });
    assert.equal(res.status, 400);
  });

  it("wrong password and unknown user give the same 401", async () => {
    await registerUser(app, "alice");
    const a = await request(app).post("/api/auth/login").send({ username: "alice", password: "nope-nope-nope" });
    const b = await request(app).post("/api/auth/login").send({ username: "nobody", password: "nope-nope-nope" });
    assert.equal(a.status, 401);
    assert.deepEqual(a.body, b.body);
  });

  it("short passwords are rejected", async () => {
    const res = await request(app).post("/api/auth/register").send({ username: "bob", password: "short" });
    assert.equal(res.status, 400);
  });

  it("/me works with a token and rejects missing, bad and deleted-user tokens", async () => {
    const { auth, user } = await registerUser(app, "alice");
    assert.equal((await request(app).get("/api/auth/me").set(auth)).body.user.username, "alice");
    assert.equal((await request(app).get("/api/auth/me")).status, 401);
    assert.equal((await request(app).get("/api/auth/me").set("Authorization", "Bearer garbage")).status, 401);
    await User.deleteOne({ _id: user._id });
    assert.equal((await request(app).get("/api/auth/me").set(auth)).status, 401);
  });

  it("logout-all revokes existing tokens", async () => {
    const { auth } = await registerUser(app, "alice");
    assert.equal((await request(app).post("/api/auth/logout-all").set(auth)).status, 204);
    assert.equal((await request(app).get("/api/auth/me").set(auth)).status, 401);
  });

  it("rate-limits auth endpoints", async () => {
    const limited = makeApp({ AUTH_RATE_LIMIT: "3" });
    const codes = [];
    for (let i = 0; i < 5; i++) {
      codes.push((await request(limited).post("/api/auth/login").send({ username: "x", password: "y" })).status);
    }
    assert.deepEqual(codes, [401, 401, 401, 429, 429]);
  });

  it("CORS only allows configured origins", async () => {
    const ok = await request(app).get("/health").set("Origin", "http://localhost:3000");
    assert.equal(ok.headers["access-control-allow-origin"], "http://localhost:3000");
    const bad = await request(app).get("/health").set("Origin", "https://evil.example");
    assert.equal(bad.headers["access-control-allow-origin"], undefined);
  });

  it("sets security headers and hides Express", async () => {
    const res = await request(app).get("/health");
    assert.equal(res.headers["x-powered-by"], undefined);
    assert.equal(res.headers["x-content-type-options"], "nosniff");
  });

  it("unknown routes -> 404 JSON", async () => {
    const res = await request(app).get("/api/nope");
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, "NOT_FOUND");
  });

  it("role checks: individuals can't use parent or student routes", async () => {
    const { auth } = await registerUser(app, "alice");
    assert.equal((await request(app).post("/api/parent/invites").set(auth)).status, 403);
    assert.equal((await request(app).get("/api/student/dashboard").set(auth)).status, 403);
  });
});

describe("env validation", () => {
  it("rejects a short JWT secret and bad Mongo URI with a clear message", async () => {
    const { loadEnv } = await import("../config/env.js");
    assert.throws(() => loadEnv({ MONGO_URI: "MONGO_URI=mongodb://x", JWT_SECRET: "short" }), /MONGO_URI.*JWT_SECRET|JWT_SECRET.*MONGO_URI/s);
    assert.throws(() => loadEnv({ MONGO_URI: "mongodb://x", JWT_SECRET: "y".repeat(40), INDEXER_ENABLED: "true" }), /INDEXER_ENABLED requires/);
    // empty optional values (as copied from .env.example) are ignored
    const env = loadEnv({ MONGO_URI: "mongodb://x", JWT_SECRET: "y".repeat(40), SENTRY_DSN: "", ALERT_WEBHOOK_URL: "", INDEXER_START_BLOCK: "" });
    assert.equal(env.SENTRY_DSN, undefined);
    assert.equal(env.INDEXER_START_BLOCK, 0);
  });
});
