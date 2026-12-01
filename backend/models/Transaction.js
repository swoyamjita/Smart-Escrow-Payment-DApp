import mongoose from "mongoose";

// Append-only ledger of campus-wallet movements. Amounts are integers in minor units.
const txSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true, index: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, enum: ["TOPUP", "CAMPUS_PAYMENT"], required: true },
    amount: { type: Number, required: true, validate: Number.isSafeInteger },
    counterparty: { type: String, maxlength: 100 },
    balanceAfter: { type: Number, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export default mongoose.model("Transaction", txSchema);
