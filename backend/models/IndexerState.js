import mongoose from "mongoose";

// Last fully processed block per (chainId, contract), so the indexer resumes after restarts.
const indexerStateSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  lastBlock: { type: Number, required: true },
});

export default mongoose.model("IndexerState", indexerStateSchema);
