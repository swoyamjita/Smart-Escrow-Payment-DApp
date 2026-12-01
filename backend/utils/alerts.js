import { logger } from "./logger.js";

/**
 * Sends a short alert to a Slack/Discord-compatible incoming webhook ({ text, content }).
 * Never throws — alerting must not break indexing.
 */
export function createAlerter(webhookUrl, { fetchImpl = fetch } = {}) {
  return async function alert(text, fields = {}) {
    logger.warn("ALERT " + text, fields);
    if (!webhookUrl) return;
    try {
      const res = await fetchImpl(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, content: text }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) logger.error("alert webhook failed", { status: res.status });
    } catch (err) {
      logger.error("alert webhook failed", { error: err.message });
    }
  };
}
