// Integration test against a real Hardhat chain. Requires ../blockchain to be installed and compiled
// (`cd ../blockchain && npm install && npx hardhat compile`); otherwise the suite is skipped.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import request from "supertest";
import { ContractFactory, JsonRpcProvider, parseEther, Wallet, ZeroAddress } from "ethers";
import Escrow from "../models/Escrow.js";
import IndexerState from "../models/IndexerState.js";
import AdminEvent from "../models/AdminEvent.js";
import { EscrowIndexer } from "../services/indexer.js";
import { makeApp, siweLogin, startDb, stopDb } from "./helpers.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const chainDir = path.resolve(here, "../../blockchain");
const hardhatCli = path.join(chainDir, "node_modules/hardhat/internal/cli/cli.js");
const artifact = path.join(chainDir, "artifacts/contracts/SmartEscrow.sol/SmartEscrow.json");
const PORT = 8547;
const DAY = 86400n;
const skip = !fs.existsSync(hardhatCli) || !fs.existsSync(artifact) ? "blockchain not installed/compiled" : false;

describe("chain indexer + escrow API", { skip }, () => {
  let node, provider, escrow, abi, address, indexer, app;
  let sender, receiver, outsider, arbiter, owner;
  const alerts = [];

  async function fund(...wallets) {
    for (const w of wallets) await provider.send("hardhat_setBalance", [w.address, "0x56BC75E2D63100000"]); // 100 ETH
  }
  const send = async (p) => (await p).wait();

  before(async () => {
    await startDb();
    node = spawn(process.execPath, [hardhatCli, "node", "--port", String(PORT)], { cwd: chainDir, stdio: "ignore" });
    provider = new JsonRpcProvider(`http://127.0.0.1:${PORT}`, undefined, { pollingInterval: 50, cacheTimeout: -1 });
    for (let i = 0; ; i++) {
      try {
        await provider.getBlockNumber();
        break;
      } catch {
        if (i > 120) throw new Error("hardhat node did not start");
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    owner = await provider.getSigner(0);
    arbiter = await provider.getSigner(1);
    ({ abi } = JSON.parse(fs.readFileSync(artifact, "utf8")));
    const { bytecode } = JSON.parse(fs.readFileSync(artifact, "utf8"));
    const c = await new ContractFactory(abi, bytecode, owner).deploy(await owner.getAddress(), await arbiter.getAddress(), 200);
    await c.waitForDeployment();
    address = (await c.getAddress()).toLowerCase();

    sender = Wallet.createRandom().connect(provider);
    receiver = Wallet.createRandom().connect(provider);
    outsider = Wallet.createRandom().connect(provider);
    await fund(sender, receiver);
    escrow = c;

    indexer = new EscrowIndexer({
      provider,
      address,
      abi,
      chainId: 31337,
      confirmations: 0,
      batchBlocks: 3,
      alert: async (text, fields) => alerts.push({ text, ...fields }),
      largeEscrowThresholds: { [ZeroAddress]: parseEther("2") },
    });
    app = makeApp({}, { chain: { chainId: 31337, address, abi, usdc: null } });
  });

  after(async () => {
    node?.kill();
    provider?.destroy();
    await stopDb();
  });

  it("mirrors a released escrow and a resolved dispute", async () => {
    const asSender = escrow.connect(sender);
    await send(asSender.createEscrow(receiver.address, ZeroAddress, ZeroAddress, parseEther("1"), 7n * DAY, 3n * DAY, { value: parseEther("1") }));
    await send(escrow.connect(receiver).markDelivered(1));
    await send(asSender.release(1));
    await send(asSender.createEscrow(receiver.address, ZeroAddress, ZeroAddress, parseEther("2"), 7n * DAY, 3n * DAY, { value: parseEther("2") }));
    await send(asSender.dispute(2));
    await send(escrow.connect(arbiter).resolve(2, 7000));

    const applied = await indexer.syncOnce();
    assert.equal(applied, 6);

    const e1 = await Escrow.findOne({ escrowId: 1 });
    assert.equal(e1.status, "Released");
    assert.equal(e1.sender, sender.address.toLowerCase());
    assert.equal(e1.receiver, receiver.address.toLowerCase());
    assert.equal(e1.amount, parseEther("1").toString());
    assert.ok(e1.reviewDeadline instanceof Date);
    assert.deepEqual(e1.events.map((e) => e.name), ["EscrowCreated", "Delivered", "Released"]);

    const e2 = await Escrow.findOne({ escrowId: 2 });
    assert.equal(e2.status, "Resolved");
    const resolved = e2.events.find((e) => e.name === "Resolved");
    assert.equal(resolved.args.fee, parseEther("0.04").toString());

    // alerts: deployment's own admin events, the 2 ETH escrow (large), and its dispute
    assert.deepEqual(alerts.map((a) => a.event), ["OwnershipTransferred", "DefaultArbiterSet", "ArbiterFeeSet", "LargeEscrow", "Disputed"]);
    assert.match(alerts[4].text, /escrow #2 disputed/);

    const s = indexer.status();
    assert.equal(s.lagBlocks, 0);
    assert.equal(s.lastError, null);
    assert.ok(s.lastSyncAt);
  });

  it("re-processing the same blocks is idempotent and doesn't re-send alerts", async () => {
    const before = alerts.length;
    await IndexerState.deleteMany({});
    await indexer.syncOnce();
    assert.equal(alerts.length, before);
    assert.equal((await Escrow.findOne({ escrowId: 1 })).events.length, 3);
    assert.equal(await Escrow.countDocuments(), 2);
  });

  it("resumes from where it stopped and ignores withdrawals", async () => {
    await send(escrow.connect(receiver).withdraw(ZeroAddress));
    assert.equal(await indexer.syncOnce(), 0);
    await send(escrow.connect(sender).createEscrow(receiver.address, ZeroAddress, ZeroAddress, 5n, 2n * DAY, DAY, { value: 5n }));
    assert.equal(await indexer.syncOnce(), 1);
    assert.equal((await Escrow.findOne({ escrowId: 3 })).status, "Funded");
  });

  it("alerts on every admin action (pause, caps, ownership)", async () => {
    alerts.length = 0;
    await send(escrow.connect(owner).pause());
    await send(escrow.connect(owner).unpause());
    await send(escrow.connect(owner).setMaxEscrowAmount(ZeroAddress, parseEther("10")));
    await send(escrow.connect(owner).transferOwnership(outsider.address));
    await indexer.syncOnce();
    assert.deepEqual(alerts.map((a) => a.event), ["Paused", "Unpaused", "MaxEscrowAmountSet", "OwnershipTransferStarted"]);
    assert.match(alerts[2].text, /maxAmount=10000000000000000000/);
    // kept as an audit log, and never alerted twice
    assert.equal(await AdminEvent.countDocuments({ name: "Paused" }), 1);
    await IndexerState.deleteMany({});
    alerts.length = 0;
    await indexer.syncOnce();
    assert.deepEqual(alerts, []);
  });

  it("records sync errors in status", async () => {
    const broken = new EscrowIndexer({ provider: { getBlockNumber: async () => { throw new Error("rpc down"); } }, address, abi, chainId: 31337 });
    await assert.rejects(broken.syncOnce(), /rpc down/);
    assert.equal(broken.status().lastError, "rpc down");
  });

  it("respects confirmations", async () => {
    const strict = new EscrowIndexer({ provider, address, abi, chainId: 31337, confirmations: 5 });
    await IndexerState.deleteMany({});
    await send(escrow.connect(receiver).markDelivered(3));
    await strict.syncOnce();
    assert.equal((await Escrow.findOne({ escrowId: 3 })).status, "Funded"); // Delivered not yet 5 blocks deep
    await provider.send("hardhat_mine", ["0x5"]);
    await strict.syncOnce();
    assert.equal((await Escrow.findOne({ escrowId: 3 })).status, "Delivered");
  });

  it("API: parties see their escrows, outsiders don't, only the sender edits metadata", async () => {
    const config = await request(app).get("/api/escrows/config");
    assert.deepEqual(config.body, { chainId: 31337, address, usdc: null });

    const s = await siweLogin(app, sender);
    const list = await request(app).get("/api/escrows?role=sender").set(s.auth);
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.items.map((e) => e.escrowId), [3, 2, 1]);
    assert.equal(list.body.items[0].events, undefined, "list omits event history");

    const filtered = await request(app).get("/api/escrows?status=Resolved").set(s.auth);
    assert.deepEqual(filtered.body.items.map((e) => e.escrowId), [2]);

    const r = await siweLogin(app, receiver);
    assert.equal((await request(app).get("/api/escrows/1").set(r.auth)).status, 200);
    assert.equal((await request(app).patch("/api/escrows/1/metadata").set(r.auth).send({ title: "hijack" })).status, 403);

    const o = await siweLogin(app, outsider);
    assert.equal((await request(app).get("/api/escrows/1").set(o.auth)).status, 403);
    assert.equal((await request(app).get("/api/escrows").set(o.auth)).body.total, 0);

    const meta = await request(app).patch("/api/escrows/1/metadata").set(s.auth).send({ title: "Logo design", description: "3 concepts" });
    assert.equal(meta.status, 200);
    assert.equal(meta.body.metadata.title, "Logo design");

    assert.equal((await request(app).get("/api/escrows/999").set(s.auth)).status, 404);
    assert.equal((await request(app).get("/api/escrows?status=Bogus").set(s.auth)).status, 400);
  });

  it("API returns 503 when no contract is configured", async () => {
    const bare = makeApp();
    assert.equal((await request(bare).get("/api/escrows/config")).status, 503);
  });
});
