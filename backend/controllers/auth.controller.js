import bcrypt from "bcryptjs";
import { z } from "zod";
import User, { SELF_SERVICE_ROLES } from "../models/User.js";
import Student from "../models/Student.js";
import { signToken } from "../utils/jwt.js";
import { unauthorized } from "../utils/errors.js";

export const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(32)
    .regex(/^[a-z0-9_.-]+$/, "letters, numbers, _ . - only"),
  password: z.string().min(8).max(128),
  role: z.enum(SELF_SERVICE_ROLES).default("individual"),
});

export const loginSchema = z.object({
  username: z.string().trim().toLowerCase().min(1).max(32),
  password: z.string().min(1).max(128),
});

// Used to keep login timing the same whether or not the username exists.
const DUMMY_HASH = bcrypt.hashSync("timing-equaliser", 12);

export const register = async (req, res) => {
  const { username, password, role } = req.valid.body; // only whitelisted fields reach the DB
  const user = await User.create({ username, password, role });
  if (role === "student") await Student.create({ user: user._id });
  res.status(201).json({ user, token: signToken(user, req.app.locals.env) });
};

export const login = async (req, res) => {
  const { username, password } = req.valid.body;
  const user = await User.findOne({ username }).select("+password +tokenVersion");
  const ok = user ? await user.matchPassword(password) : await bcrypt.compare(password, DUMMY_HASH);
  if (!user || !ok) throw unauthorized("Invalid username or password");
  res.json({ user, token: signToken(user, req.app.locals.env) });
};

export const me = async (req, res) => {
  res.json({ user: req.user });
};

export const logoutEverywhere = async (req, res) => {
  await User.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 } });
  res.status(204).end();
};
