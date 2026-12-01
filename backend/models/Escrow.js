import mongoose from "mongoose";

export const ESCROW_STATUSES = ["None", "Funded", "Delivered", "Disputed", "Released", "Refunded", "Resolved"];

/**
 * Read-only mirror of SmartEscrow on-chain state, written ONLY by the indexer.
 * The chain is the source of truth; this exists for search, dashboards and notifications.
 * `metadata` is the one off-chain part (job title/description), editable by the sender.
 */
const escrowSchema = new mongoose.Schema(
  {
    chainId: { type: Number, required: true },
    contract: { type: String, required: true, lowercase: true },
    escrowId: { type: Number, required: true },
    sender: { type: String, lowercase: true, index: true },
    receiver: { type: String, lowercase: true, index: true },
    arbiter: { type: String, lowercase: true, index: true },
    token: { type: String, lowercase: true },
    amount: { type: String }, // uint256 as decimal string — never a JS number
    deliveryDeadline: Date,
    reviewPeriodSeconds: Number,
    reviewDeadline: { type: Date, default: null },
    disputedAt: { type: Date, default: null },
    arbiterFeeBps: Number,
    status: { type: String, enum: ESCROW_STATUSES },
    lastEventBlock: Number,
    events: [
      {
        _id: false,
        key: String, // `${txHash}:${logIndex}` — makes indexing idempotent
        name: String,
        txHash: String,
        logIndex: Number,
        blockNumber: Number,
        args: mongoose.Schema.Types.Mixed,
      },
    ],
    metadata: {
      title: { type: String, maxlength: 120 },
      description: { type: String, maxlength: 2000 },
    },
  },
  { timestamps: true }
);

escrowSchema.index({ chainId: 1, contract: 1, escrowId: 1 }, { unique: true });

export default mongoose.model("Escrow", escrowSchema);
