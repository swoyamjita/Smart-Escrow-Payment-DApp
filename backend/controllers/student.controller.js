import mongoose from "mongoose";
import { z } from "zod";
import Invite from "../models/Invite.js";
import Student from "../models/Student.js";
import Transaction from "../models/Transaction.js";
import { badRequest, conflict, notFound } from "../utils/errors.js";

export const MAX_PAYMENT = 1_000_000;

export const linkSchema = z.object({ code: z.string().trim().min(4).max(32) });
export const paySchema = z.object({
  merchant: z.string().trim().min(1).max(100),
  amount: z.number().int().positive().max(MAX_PAYMENT),
});

async function myStudent(req) {
  const student = await Student.findOne({ user: req.user._id });
  if (!student) throw notFound("Student profile not found");
  return student;
}

export const dashboard = async (req, res) => {
  const student = await myStudent(req);
  res.json({ balance: student.balance, linkedToParent: Boolean(student.parent) });
};

export const linkParent = async (req, res) => {
  const student = await myStudent(req);
  if (student.parent) throw conflict("Already linked to a parent");

  // Atomically claim the invite so it can only ever be used once.
  const invite = await Invite.findOneAndUpdate(
    { code: req.valid.body.code, usedBy: null, expiresAt: mongoose.trusted({ $gt: new Date() }) },
    { $set: { usedBy: req.user._id } },
    { new: true }
  );
  if (!invite) throw badRequest("Invalid or expired invite code");

  const linked = await Student.findOneAndUpdate({ _id: student._id, parent: null }, { $set: { parent: invite.parent } }, { new: true });
  if (!linked) throw conflict("Already linked to a parent");
  res.json({ linkedToParent: true });
};

export const pay = async (req, res) => {
  const { merchant, amount } = req.valid.body;
  // Atomic check-and-debit: two concurrent payments can never both spend the same balance.
  const student = await Student.findOneAndUpdate(
    { user: req.user._id, balance: mongoose.trusted({ $gte: amount }) },
    { $inc: { balance: -amount } },
    { new: true }
  );
  if (!student) {
    await myStudent(req); // 404 if there is no profile at all
    throw badRequest("Insufficient balance");
  }
  const tx = await Transaction.create({
    student: student._id,
    actor: req.user._id,
    type: "CAMPUS_PAYMENT",
    amount,
    counterparty: merchant,
    balanceAfter: student.balance,
  });
  res.json({ transaction: tx, balance: student.balance });
};

export const history = async (req, res) => {
  const student = await myStudent(req);
  const { page, limit } = req.valid.query;
  const items = await Transaction.find({ student: student._id })
    .sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * limit)
    .limit(limit);
  res.json({ items, page, limit });
};
