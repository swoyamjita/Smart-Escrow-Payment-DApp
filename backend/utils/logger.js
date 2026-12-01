// Minimal structured logger: one JSON object per line on stdout/stderr, ready for any log collector.
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[process.env.LOG_LEVEL] ?? (process.env.NODE_ENV === "test" ? LEVELS.error : LEVELS.info);

function write(level, msg, fields = {}) {
  if (LEVELS[level] < threshold) return;
  const line = JSON.stringify({ time: new Date().toISOString(), level, msg, ...fields });
  (level === "error" || level === "warn" ? process.stderr : process.stdout).write(line + "\n");
}

export const logger = {
  debug: (msg, f) => write("debug", msg, f),
  info: (msg, f) => write("info", msg, f),
  warn: (msg, f) => write("warn", msg, f),
  error: (msg, f) => write("error", msg, f),
};
