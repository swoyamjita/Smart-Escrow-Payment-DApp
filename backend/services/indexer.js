import { Contract, Interface } from "ethers";
import mongoose from "mongoose";
import Escrow, { ESCROW_STATUSES } from "../models/Escrow.js";
import IndexerState from "../models/IndexerState.js";
import AdminEvent from "../models/AdminEvent.js";

const ESCROW_EVENTS = new Set(["EscrowCreated", "Delivered", "Released", "Refunded", "Disputed", "Resolved"]);
// Owner/admin actions are rare and security-relevant: every one of them raises an alert.
const ADMIN_EVENTS = new Set([
  "Paused",
  "Unpaused",
  "OwnershipTransferStarted",
  "OwnershipTransferred",
  "TokenAllowed",
  "MaxEscrowAmountSet",
  "DefaultArbiterSet",
  "ArbiterFeeSet",
]);

const toPlain = (v) => (typeof v === "bigint" ? v.toString() : v);
const toDate = (secs) => (secs && BigInt(secs) > 0n ? new Date(Number(secs) * 1000) : null);

/**
 * Polls SmartEscrow logs and mirrors each escrow into MongoDB.
 *
 * - Only processes blocks that are `confirmations` deep, to avoid most reorgs.
 * - For every event it re-reads the escrow's full on-chain state at that block, so the mirror can't drift
 *   from the contract even if we mis-handle an event type.
 * - Idempotent: events are keyed by txHash:logIndex, so re-processing a block range is harmless.
 * - Resumes from the last processed block stored in IndexerState.
 */
export class EscrowIndexer {
  constructor({
    provider,
    address,
    abi,
    chainId,
    startBlock = 0,
    confirmations = 2,
    batchBlocks = 2000,
    pollMs = 4000,
    log = console,
    alert = async () => {},
    largeEscrowThresholds = {}, // { [tokenAddressLowercase]: bigint } — alert when an escrow is at least this big
  }) {
    this.provider = provider;
    this.address = address.toLowerCase();
    this.chainId = Number(chainId);
    this.iface = new Interface(abi);
    this.contract = new Contract(address, abi, provider);
    this.startBlock = startBlock;
    this.confirmations = confirmations;
    this.batchBlocks = batchBlocks;
    this.pollMs = pollMs;
    this.log = log;
    this.key = `${this.chainId}:${this.address}`;
    this.timer = null;
    this.running = false;
    this.alert = alert;
    this.largeEscrowThresholds = largeEscrowThresholds;
    this._status = { lastSyncedBlock: null, head: null, lagBlocks: null, lastSyncAt: null, lastError: null };
  }

  /** Health snapshot for the /ready endpoint. */
  status() {
    return { ...this._status };
  }

  /** Processes all confirmed blocks not yet indexed. Returns the number of events applied. */
  async syncOnce() {
    try {
      const applied = await this._sync();
      this._status.lastError = null;
      return applied;
    } catch (err) {
      this._status.lastError = err.message;
      throw err;
    }
  }

  async _sync() {
    const head = await this.provider.getBlockNumber();
    this._status.head = head;
    const target = head - this.confirmations;
    const state = await IndexerState.findOne({ key: this.key });
    let from = state ? state.lastBlock + 1 : this.startBlock;
    let applied = 0;

    while (from <= target) {
      const to = Math.min(from + this.batchBlocks - 1, target);
      const logs = await this.provider.getLogs({ address: this.address, fromBlock: from, toBlock: to });
      logs.sort((a, b) => a.blockNumber - b.blockNumber || a.index - b.index);
      for (const log of logs) {
        if (await this.applyLog(log)) applied++;
      }
      await IndexerState.updateOne({ key: this.key }, { $set: { lastBlock: to } }, { upsert: true });
      from = to + 1;
    }
    const synced = Math.max(from - 1, state?.lastBlock ?? -1);
    Object.assign(this._status, { lastSyncedBlock: synced, lagBlocks: Math.max(0, head - synced), lastSyncAt: new Date().toISOString() });
    return applied;
  }

  async applyLog(log) {
    let parsed;
    try {
      parsed = this.iface.parseLog(log);
    } catch {
      return false; // not one of ours
    }
    if (!parsed) return false;
    if (ADMIN_EVENTS.has(parsed.name)) {
      const argObj = Object.fromEntries(parsed.fragment.inputs.map((input, i) => [input.name, toPlain(parsed.args[i])]));
      const { upsertedCount } = await AdminEvent.updateOne(
        { key: `${this.chainId}:${log.transactionHash}:${log.index}` },
        {
          $setOnInsert: {
            chainId: this.chainId,
            contract: this.address,
            name: parsed.name,
            args: argObj,
            txHash: log.transactionHash,
            blockNumber: log.blockNumber,
          },
        },
        { upsert: true }
      );
      if (!upsertedCount) return false; // already seen: don't alert twice
      const args = Object.entries(argObj).map(([k, v]) => `${k}=${v}`).join(" ");
      await this.alert(`[SmartEscrow ${this.chainId}] admin event ${parsed.name} ${args} (tx ${log.transactionHash})`, {
        event: parsed.name,
        txHash: log.transactionHash,
      });
      return false;
    }
    if (!ESCROW_EVENTS.has(parsed.name)) return false; // Withdrawn

    const escrowId = Number(parsed.args.id);
    const e = await this.contract.getEscrow(escrowId, { blockTag: log.blockNumber });
    const filter = { chainId: this.chainId, contract: this.address, escrowId };

    await Escrow.updateOne(
      filter,
      {
        $set: {
          sender: e.sender,
          receiver: e.receiver,
          arbiter: e.arbiter,
          token: e.token,
          amount: e.amount.toString(),
          deliveryDeadline: toDate(e.deliveryDeadline),
          reviewPeriodSeconds: Number(e.reviewPeriod),
          reviewDeadline: toDate(e.reviewDeadline),
          disputedAt: toDate(e.disputedAt),
          arbiterFeeBps: Number(e.arbiterFeeBps),
          status: ESCROW_STATUSES[Number(e.status)],
          lastEventBlock: log.blockNumber,
        },
      },
      { upsert: true }
    );

    const key = `${log.transactionHash}:${log.index}`;
    const args = Object.fromEntries(parsed.fragment.inputs.map((input, i) => [input.name, toPlain(parsed.args[i])]));
    const pushed = await Escrow.updateOne(
      { ...filter, "events.key": mongoose.trusted({ $ne: key }) },
      {
        $push: {
          events: { key, name: parsed.name, txHash: log.transactionHash, logIndex: log.index, blockNumber: log.blockNumber, args },
        },
      }
    );

    // Alert only the first time we see an event, so re-processing blocks never re-sends alerts.
    if (pushed.modifiedCount === 1) {
      if (parsed.name === "Disputed") {
        await this.alert(`[SmartEscrow ${this.chainId}] escrow #${escrowId} disputed by ${args.by} — arbiter ${e.arbiter} must resolve`, {
          event: "Disputed",
          escrowId,
        });
      }
      const threshold = this.largeEscrowThresholds[e.token.toLowerCase()];
      if (parsed.name === "EscrowCreated" && threshold && e.amount >= threshold) {
        await this.alert(`[SmartEscrow ${this.chainId}] large escrow #${escrowId}: ${e.amount} (token ${e.token})`, {
          event: "LargeEscrow",
          escrowId,
        });
      }
    }
    return true;
  }

  start() {
    if (this.running) return;
    this.running = true;
    const tick = async () => {
      try {
        const n = await this.syncOnce();
        if (n) this.log.info?.(`[indexer] applied ${n} event(s)`);
      } catch (err) {
        this.log.error?.("[indexer] sync failed, will retry:", err.message);
      }
      if (this.running) this.timer = setTimeout(tick, this.pollMs);
    };
    tick();
  }

  stop() {
    this.running = false;
    clearTimeout(this.timer);
  }
}
