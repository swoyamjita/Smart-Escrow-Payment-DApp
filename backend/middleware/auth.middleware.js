import User from "../models/User.js";
import { verifyToken } from "../utils/jwt.js";
import { unauthorized } from "../utils/errors.js";

export const protect = async (req, res, next) => {
  const [scheme, token] = (req.headers.authorization || "").split(" ");
  if (scheme !== "Bearer" || !token) throw unauthorized();

  let payload;
  try {
    payload = verifyToken(token, req.app.locals.env);
  } catch {
    throw unauthorized("Invalid or expired token");
  }

  const user = await User.findById(payload.sub).select("+tokenVersion");
  // Deleted users and tokens revoked via "log out everywhere" are rejected.
  if (!user || user.tokenVersion !== payload.tv) throw unauthorized("Invalid or expired token");
  req.user = user;
  next();
};
