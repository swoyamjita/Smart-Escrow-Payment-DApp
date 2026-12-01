import mongoose from "mongoose";

// Audit log of owner/admin actions on the contract (pause, caps, ownership…), written by the indexer.
// The unique key also guarantees each action alerts exactly once, even if blocks are re-processed.
const adminEventSchema = new mongoose.Schema(
  {
    chainId: { type: Number, required: true },
    contract: { type: String, required: true, lowercase: true },
    key: { type: String, required: true, unique: true }, // chainId:txHash:logIndex
    name: { type: String, required: true },
    args: mongoose.Schema.Types.Mixed,
    txHash: String,
    blockNumber: Number,
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export default mongoose.model("AdminEvent", adminEventSchema);
