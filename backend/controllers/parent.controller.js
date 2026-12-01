import crypto from "crypto";
import { z } from "zod";
import Invite from "../models/Invite.js";
import Student from "../models/Student.js";
import Transaction from "../models/Transaction.js";
import { notFound } from "../utils/errors.js";

const INVITE_TTL_MS = 48 * 60 * 60 * 1000;
export const MAX_TOPUP = 1_000_000; // minor units per top-up (e.g. ₹10,000.00 in paise)

export const studentParams = z.object({ studentId: z.string().regex(/^[a-f0-9]{24}$/, "invalid id") });
export const topupSchema = z.object({ amount: z.number().int().positive().max(MAX_TOPUP) });
export const pageSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createInvite = async (req, res) => {
  const invite = await Invite.create({
    code: crypto.randomBytes(6).toString("base64url"),
    parent: req.user._id,
    expiresAt: new Date(Date.now() + INVITE_TTL_MS),
  });
  res.status(201).json({ code: invite.code, expiresAt: invite.expiresAt });
};

export const listStudents = async (req, res) => {
  const students = await Student.find({ parent: req.user._id }).populate("user", "username");
  res.json({ students });
};

/**
 * NOTE: this credits the wallet directly. In production the credit must only happen after a
 * confirmed payment from a payment provider (e.g. a UPI/Razorpay webhook), never from this call alone.
 */
export const topup = async (req, res) => {
  const { amount } = req.valid.body;
  // Atomic: only matches a student linked to this parent, and $inc can't lose concurrent updates.
  const student = await Student.findOneAndUpdate(
    { _id: req.valid.params.studentId, parent: req.user._id },
    { $inc: { balance: amount } },
    { new: true }
  );
  if (!student) throw notFound("Student not found");
  await Transaction.create({ student: student._id, actor: req.user._id, type: "TOPUP", amount, balanceAfter: student.balance });
  res.json({ balance: student.balance });
};

export const studentTransactions = async (req, res) => {
  const student = await Student.findOne({ _id: req.valid.params.studentId, parent: req.user._id });
  if (!student) throw notFound("Student not found");
  const { page, limit } = req.valid.query;
  const items = await Transaction.find({ student: student._id })
    .sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * limit)
    .limit(limit);
  res.json({ items, page, limit });
};

