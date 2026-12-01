import jwt from "jsonwebtoken";

export function signToken(user, env) {
  return jwt.sign({ sub: String(user._id), role: user.role, tv: user.tokenVersion ?? 0 }, env.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: env.JWT_EXPIRES_IN,
  });
}

export function verifyToken(token, env) {
  return jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });
}
