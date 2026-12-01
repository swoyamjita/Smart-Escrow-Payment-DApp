import crypto from "crypto";
import { logger } from "../utils/logger.js";

// Tags every request with an id (echoed as X-Request-Id) and logs method, path, status and duration.
export function requestLog(req, res, next) {
  const incoming = req.get("x-request-id");
  req.id = incoming && /^[\w-]{1,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  res.set("X-Request-Id", req.id);
  const start = process.hrtime.bigint();
  res.on("finish", () => {
    // originalUrl, not req.path: routers rewrite req.path to be relative. Strip the query string so
    // tokens or personal data in query params never reach the logs.
    const path = req.originalUrl.split("?")[0];
    if (path === "/health" || path === "/ready") return;
    logger.info("request", {
      requestId: req.id,
      method: req.method,
      path,
      status: res.statusCode,
      ms: Number((process.hrtime.bigint() - start) / 1_000_000n),
    });
  });
  next();
}
