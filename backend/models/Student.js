import mongoose from "mongoose";

const studentSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  parent: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  tokenBalance: { type: Number, default: 0 },
});

export default mongoose.model("Student", studentSchema);
