import express from "express";
import cors from "cors";
import helmet from "helmet";
import authRoutes from "./routes/auth.routes.js";
import escrowRoutes from "./routes/escrow.routes.js";
import parentRoutes from "./routes/parent.routes.js";
import studentRoutes from "./routes/student.routes.js";
import mongoose from "mongoose";
import { errorHandler, notFoundHandler } from "./middleware/error.middleware.js";
import { requestLog } from "./middleware/requestLog.middleware.js";

/**
 * Builds the Express app. `chain` is { chainId, address, abi, usdc } once the contract is known
 * (it can also be attached later via app.locals.chain).
 */
export function createApp(env, { chain = null } = {}) {
  const app = express();
  app.locals.env = env;
  app.locals.chain = chain;

  app.disable("x-powered-by");
  app.locals.indexer = null; // set by server.js once the indexer runs; exposes status()
  app.use(requestLog);
  if (env.TRUST_PROXY) app.set("trust proxy", 1); // needed for correct client IPs behind a load balancer
  app.use(helmet());
  const origins = env.CORS_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean);
  app.use(cors({ origin: (origin, cb) => cb(null, !origin || origins.includes(origin)) }));
  app.use(express.json({ limit: "20kb" }));

  // Liveness: the process is up.
  app.get("/health", (req, res) => res.json({ status: "ok", chain: Boolean(app.locals.chain) }));
  // Readiness: safe to send traffic. Point uptime monitors / load balancers here.
  app.get("/ready", (req, res) => {
    const checks = { database: mongoose.connection.readyState === 1 ? "ok" : "down" };
    if (env.INDEXER_ENABLED) {
      const s = app.locals.indexer?.status();
      if (!s) checks.indexer = "not started";
      else if (s.lagBlocks === null || s.lagBlocks > env.INDEXER_MAX_LAG_BLOCKS) checks.indexer = "lagging";
      else checks.indexer = "ok";
      checks.indexerDetail = s ?? undefined;
    }
    const ok = checks.database === "ok" && (!env.INDEXER_ENABLED || checks.indexer === "ok");
    res.status(ok ? 200 : 503).json({ status: ok ? "ok" : "degraded", checks });
  });
  app.use("/api/auth", authRoutes(env));
  app.use("/api/escrows", escrowRoutes);
  app.use("/api/parent", parentRoutes);
  app.use("/api/student", studentRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
