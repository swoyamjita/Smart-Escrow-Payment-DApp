import mongoose from "mongoose";

// Single-use nonces for Sign-In with Ethereum. MongoDB deletes them automatically after expiry.
const siweNonceSchema = new mongoose.Schema({
  nonce: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
});

export default mongoose.model("SiweNonce", siweNonceSchema);
