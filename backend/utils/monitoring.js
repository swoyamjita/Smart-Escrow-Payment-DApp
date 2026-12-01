import { logger } from "./logger.js";

let sentry = null;

/** Enables Sentry error reporting when SENTRY_DSN is set. No-op otherwise. */
export async function initMonitoring(env) {
  if (!env.SENTRY_DSN) return;
  sentry = await import("@sentry/node");
  sentry.init({ dsn: env.SENTRY_DSN, environment: env.NODE_ENV, tracesSampleRate: 0, sendDefaultPii: false });
  logger.info("Sentry error reporting enabled");
}

export function reportError(err, context = {}) {
  logger.error(err?.message || String(err), { ...context, stack: err?.stack });
  sentry?.captureException(err, { extra: context });
}
