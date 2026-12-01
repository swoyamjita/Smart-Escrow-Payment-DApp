import express from "express";
import rateLimit from "express-rate-limit";
import { login, logoutEverywhere, me, register, registerSchema, loginSchema } from "../controllers/auth.controller.js";
import { getNonce, linkWallet, siweLogin, siweVerifySchema } from "../controllers/siwe.controller.js";
import { protect } from "../middleware/auth.middleware.js";
import { validate } from "../middleware/validate.js";

export default function authRoutes(env) {
  const router = express.Router();
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: env.AUTH_RATE_LIMIT,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: { code: "RATE_LIMITED", message: "Too many attempts, try again later" } },
  });

  router.post("/register", limiter, validate({ body: registerSchema }), register);
  router.post("/login", limiter, validate({ body: loginSchema }), login);
  router.get("/me", protect, me);
  router.post("/logout-all", protect, logoutEverywhere);

  // Sign-In with Ethereum (EIP-4361)
  router.get("/siwe/nonce", limiter, getNonce);
  router.post("/siwe/verify", limiter, validate({ body: siweVerifySchema }), siweLogin);
  router.post("/wallet", protect, validate({ body: siweVerifySchema }), linkWallet);
  return router;
}
