import mongoose from "mongoose";

// One-time code a parent shares with their child; the student redeems it to link accounts.
const inviteSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    parent: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    usedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

export default mongoose.model("Invite", inviteSchema);
