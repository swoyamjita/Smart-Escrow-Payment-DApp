import mongoose from "mongoose";

const txSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    type: String,
    amount: Number,
    paidTo: String,
    status: String,
  },
  { timestamps: true }
);

export default mongoose.model("Transaction", txSchema);
