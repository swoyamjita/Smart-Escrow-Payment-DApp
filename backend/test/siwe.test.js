import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { Wallet } from "ethers";
import { makeApp, registerUser, resetDb, siweLogin, siweMessage, startDb, stopDb } from "./helpers.js";

describe("Sign-In with Ethereum", () => {
  let app;
  before(async () => {
    await startDb();
    app = makeApp({}, { chain: { chainId: 31337, address: "0x0000000000000000000000000000000000000001", abi: [] } });
  });
  after(stopDb);
  beforeEach(resetDb);

  it("signs up a new wallet, then signs it in again", async () => {
    const w = Wallet.createRandom();
    const first = await request(app).post("/api/auth/siwe/verify").send(await siweMessage(app, w));
    assert.equal(first.status, 201);
    assert.equal(first.body.user.walletAddress, w.address.toLowerCase());
    const second = await request(app).post("/api/auth/siwe/verify").send(await siweMessage(app, w));
    assert.equal(second.status, 200);
    assert.equal(second.body.user._id, first.body.user._id);
  });

  it("a signed message can't be replayed", async () => {
    const payload = await siweMessage(app, Wallet.createRandom());
    assert.equal((await request(app).post("/api/auth/siwe/verify").send(payload)).status, 201);
    const replay = await request(app).post("/api/auth/siwe/verify").send(payload);
    assert.equal(replay.status, 401);
  });

  it("rejects a nonce we never issued", async () => {
    const w = Wallet.createRandom();
    const payload = await siweMessage(app, w);
    const forged = payload.message.replace(/Nonce: \w+/, "Nonce: abcdefgh12345678");
    const res = await request(app).post("/api/auth/siwe/verify").send({ message: forged, signature: await w.signMessage(forged) });
    assert.equal(res.status, 401);
  });

  it("rejects a message for another domain (phishing site)", async () => {
    const res = await request(app).post("/api/auth/siwe/verify").send(await siweMessage(app, Wallet.createRandom(), { domain: "evil.example" }));
    assert.equal(res.status, 401);
  });

  it("accepts any domain in a comma-separated SIWE_DOMAIN list, and only those", async () => {
    const multi = makeApp({ SIWE_DOMAIN: "localhost:3000, 127.0.0.1:3000" }, { chain: { chainId: 31337, address: "0x0000000000000000000000000000000000000001", abi: [] } });
    const ok = await request(multi).post("/api/auth/siwe/verify").send(await siweMessage(multi, Wallet.createRandom(), { domain: "127.0.0.1:3000" }));
    assert.equal(ok.status, 201);
    const bad = await request(multi).post("/api/auth/siwe/verify").send(await siweMessage(multi, Wallet.createRandom(), { domain: "evil.example" }));
    assert.equal(bad.status, 401);
  });

  it("rejects the wrong chain", async () => {
    const res = await request(app).post("/api/auth/siwe/verify").send(await siweMessage(app, Wallet.createRandom(), { chainId: 1 }));
    assert.equal(res.status, 401);
    assert.equal(res.body.error.message, "Wrong chain");
  });

  it("rejects a signature from a different wallet", async () => {
    const payload = await siweMessage(app, Wallet.createRandom());
    payload.signature = await Wallet.createRandom().signMessage(payload.message);
    assert.equal((await request(app).post("/api/auth/siwe/verify").send(payload)).status, 401);
  });

  it("links a wallet to a password account, once", async () => {
    const w = Wallet.createRandom();
    const alice = await registerUser(app, "alice");
    const res = await request(app).post("/api/auth/wallet").set(alice.auth).send(await siweMessage(app, w));
    assert.equal(res.status, 200);
    assert.equal(res.body.user.walletAddress, w.address.toLowerCase());

    const bob = await registerUser(app, "bob");
    const steal = await request(app).post("/api/auth/wallet").set(bob.auth).send(await siweMessage(app, w));
    assert.equal(steal.status, 409);
  });

  it("wallet users can't call escrow APIs without a linked wallet; password users get a clear error", async () => {
    const alice = await registerUser(app, "alice");
    const res = await request(app).get("/api/escrows").set(alice.auth);
    assert.equal(res.status, 403);
    assert.match(res.body.error.message, /Link a wallet/);
    const w = await siweLogin(app, Wallet.createRandom());
    assert.equal((await request(app).get("/api/escrows").set(w.auth)).status, 200);
  });
});
