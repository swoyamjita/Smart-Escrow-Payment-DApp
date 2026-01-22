import User from "../models/User.js";
import jwt from "jsonwebtoken";

const generateToken = (id, role) =>
  jwt.sign({ id, role }, process.env.JWT_SECRET, { expiresIn: "1d" });

export const register = async (req, res) => {
  const user = await User.create(req.body);
  res.json({
    user,
    token: generateToken(user._id, user.role),
  });
};

export const login = async (req, res) => {
  const { username, password } = req.body;
  const user = await User.findOne({ username });

  if (!user || !(await user.matchPassword(password)))
    return res.status(401).json({ message: "Invalid" });

  res.json({
    user,
    token: generateToken(user._id, user.role),
  });
};
