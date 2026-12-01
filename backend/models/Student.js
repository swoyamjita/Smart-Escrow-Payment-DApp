import mongoose from "mongoose";

// Campus wallet for a student. Balance is an integer in minor units (e.g. paise) — never a float.
const studentSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    parent: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
    balance: {
      type: Number,
      default: 0,
      min: 0,
      validate: { validator: Number.isSafeInteger, message: "balance must be an integer" },
    },
  },
  { timestamps: true }
);

export default mongoose.model("Student", studentSchema);
