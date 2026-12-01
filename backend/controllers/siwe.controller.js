import { z } from "zod";
import { generateNonce, SiweMessage } from "siwe";
import User from "../models/User.js";
import SiweNonce from "../models/SiweNonce.js";
import { signToken } from "../utils/jwt.js";
import { conflict, unauthorized } from "../utils/errors.js";

const NONCE_TTL_MS = 10 * 60 * 1000;

export const siweVerifySchema = z.object({
  message: z.string().min(1).max(4000),
  signature: z.string().regex(/^0x[0-9a-fA-F]+$/, "hex signature"),
});

export const getNonce = async (req, res) => {
  const nonce = generateNonce();
  await SiweNonce.create({ nonce, expiresAt: new Date(Date.now() + NONCE_TTL_MS) });
  res.json({ nonce });
};

/** Verifies an EIP-4361 message and returns the lower-cased address, or throws 401. */
async function verifySiwe(req) {
  const { message, signature } = req.valid.body;
  const env = req.app.locals.env;
  let siwe;
  try {
    siwe = new SiweMessage(message);
  } catch {
    throw unauthorized("Malformed sign-in message");
  }

  // Single use: the nonce must have been issued by us, be unexpired, and is consumed right here.
  const issued = await SiweNonce.findOneAndDelete({ nonce: siwe.nonce });
  if (!issued || issued.expiresAt < new Date()) throw unauthorized("Unknown or expired nonce");

  const expectedChainId = req.app.locals.chain?.chainId;
  if (expectedChainId && siwe.chainId !== expectedChainId) throw unauthorized("Wrong chain");

  // SIWE_DOMAIN may list several hosts (e.g. "app.example.com,www.example.com").
  const allowedDomains = env.SIWE_DOMAIN.split(",").map((d) => d.trim());
  if (!allowedDomains.includes(siwe.domain)) throw unauthorized("Invalid signature");

  try {
    const { data } = await siwe.verify({ signature, domain: siwe.domain, nonce: issued.nonce });
    return data.address.toLowerCase();
  } catch {
    throw unauthorized("Invalid signature");
  }
}

/** Sign in (or sign up) with a wallet. */
export const siweLogin = async (req, res) => {
  const address = await verifySiwe(req);
  let user = await User.findOne({ walletAddress: address }).select("+tokenVersion");
  const created = !user;
  if (!user) user = await User.create({ walletAddress: address, role: "individual" });
  res.status(created ? 201 : 200).json({ user, token: signToken(user, req.app.locals.env) });
};

/** Attach a wallet to the logged-in (username/password) account. */
export const linkWallet = async (req, res) => {
  const address = await verifySiwe(req);
  const owner = await User.findOne({ walletAddress: address });
  if (owner && !owner._id.equals(req.user._id)) throw conflict("Wallet is linked to another account");
  req.user.walletAddress = address;
  await req.user.save();
  res.json({ user: req.user });
};
