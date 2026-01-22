import mongoose from "mongoose";

const lockerSchema = new mongoose.Schema(
  {
    sender: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    receiver: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    amount: Number,
    serviceName: String,
    status: { type: String, default: "LOCKED" },
  },
  { timestamps: true }
);

export default mongoose.model("Locker", lockerSchema);
