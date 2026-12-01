import { z } from "zod";
import mongoose from "mongoose";
import Escrow from "../models/Escrow.js";
import { AppError, forbidden, notFound } from "../utils/errors.js";

export const listSchema = z.object({
  role: z.enum(["sender", "receiver", "arbiter", "any"]).default("any"),
  status: z.enum(["Funded", "Delivered", "Disputed", "Released", "Refunded", "Resolved"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const idParams = z.object({ escrowId: z.coerce.number().int().positive() });
export const metadataSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).default(""),
});

function chainOrThrow(req) {
  const chain = req.app.locals.chain;
  if (!chain) throw new AppError(503, "CHAIN_UNAVAILABLE", "Escrow contract is not configured yet");
  return chain;
}

function walletOrThrow(req) {
  if (!req.user.walletAddress) throw forbidden("Link a wallet first (POST /api/auth/wallet)");
  return req.user.walletAddress;
}

const isParty = (doc, wallet) => [doc.sender, doc.receiver, doc.arbiter].includes(wallet);

export const getConfig = (req, res) => {
  const { chainId, address, usdc } = chainOrThrow(req); // never leak internal fields such as deployBlock/abi
  res.json({ chainId, address, usdc });
};

export const listMine = async (req, res) => {
  const chain = chainOrThrow(req);
  const wallet = walletOrThrow(req);
  const { role, status, page, limit } = req.valid.query;
  const filter = { chainId: chain.chainId, contract: chain.address };
  if (role === "any") filter.$or = [{ sender: wallet }, { receiver: wallet }, { arbiter: wallet }];
  else filter[role] = wallet;
  if (status) filter.status = status;

  const q = mongoose.trusted(filter); // values come from validated input / the server, not raw user JSON
  const [items, total] = await Promise.all([
    Escrow.find(q).select("-events").sort({ escrowId: -1 }).skip((page - 1) * limit).limit(limit),
    Escrow.countDocuments(q),
  ]);
  res.json({ items, page, limit, total });
};

export const getOne = async (req, res) => {
  const chain = chainOrThrow(req);
  const doc = await Escrow.findOne({ chainId: chain.chainId, contract: chain.address, escrowId: req.valid.params.escrowId });
  if (!doc) throw notFound("Escrow not found (it may not be indexed yet)");
  if (req.user.role !== "admin" && !isParty(doc, req.user.walletAddress)) throw forbidden();
  res.json(doc);
};

export const setMetadata = async (req, res) => {
  const chain = chainOrThrow(req);
  const wallet = walletOrThrow(req);
  const doc = await Escrow.findOne({ chainId: chain.chainId, contract: chain.address, escrowId: req.valid.params.escrowId });
  if (!doc) throw notFound("Escrow not found (it may not be indexed yet)");
  if (doc.sender !== wallet) throw forbidden("Only the sender can edit the description");
  doc.metadata = req.valid.body;
  await doc.save();
  res.json(doc);
};
