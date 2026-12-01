import { AppError } from "../utils/errors.js";
import { reportError } from "../utils/monitoring.js";

export function notFoundHandler(req, res) {
  res.status(404).json({ error: { code: "NOT_FOUND", message: "Route not found" } });
}

// Central error handler: consistent JSON, never leaks stack traces or internals to clients.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
  }
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ error: { code: "INVALID_JSON", message: "Malformed JSON body" } });
  }
  if (err?.type === "entity.too.large") {
    return res.status(413).json({ error: { code: "PAYLOAD_TOO_LARGE", message: "Request body too large" } });
  }
  if (err?.code === 11000) {
    return res.status(409).json({ error: { code: "CONFLICT", message: "Already exists" } });
  }
  if (err?.name === "CastError") {
    return res.status(400).json({ error: { code: "BAD_REQUEST", message: "Invalid id" } });
  }
  reportError(err, { requestId: req.id, method: req.method, path: req.path });
  res.status(500).json({ error: { code: "INTERNAL", message: "Internal server error" } });
}
