import mongoose from "mongoose";
import bcrypt from "bcryptjs";

export const SELF_SERVICE_ROLES = ["individual", "student", "parent"];
export const ROLES = [...SELF_SERVICE_ROLES, "admin"]; // admin is only ever assigned server-side

const userSchema = new mongoose.Schema(
  {
    // Username/password users have these; wallet-only (SIWE) users may not.
    username: { type: String, unique: true, sparse: true, lowercase: true, trim: true },
    password: { type: String, select: false },
    role: { type: String, enum: ROLES, default: "individual" },
    // Lower-cased 0x address, linked via Sign-In with Ethereum.
    walletAddress: { type: String, unique: true, sparse: true, lowercase: true },
    // Bump to invalidate every JWT issued to this user ("log out everywhere").
    tokenVersion: { type: Number, default: 0, select: false },
  },
  {
    timestamps: true,
    toJSON: {
      transform(doc, ret) {
        delete ret.password;
        delete ret.tokenVersion;
        delete ret.__v;
        return ret;
      },
    },
  }
);

userSchema.pre("save", async function () {
  if (!this.isModified("password") || !this.password) return;
  this.password = await bcrypt.hash(this.password, 12);
});

userSchema.methods.matchPassword = function (pw) {
  return this.password ? bcrypt.compare(pw, this.password) : Promise.resolve(false);
};

export default mongoose.model("User", userSchema);
