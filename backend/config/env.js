import { z } from "zod";

const bool = z.enum(["true", "false"]).default("false").transform((v) => v === "true");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(5000),
  MONGO_URI: z.string().regex(/^mongodb(\+srv)?:\/\//, 'must start with "mongodb://" or "mongodb+srv://"'),
  JWT_SECRET: z.string().min(32, "must be at least 32 characters"),
  JWT_EXPIRES_IN: z.string().default("1h"),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  AUTH_RATE_LIMIT: z.coerce.number().int().positive().default(20), // requests per 15 min per IP
  TRUST_PROXY: bool,
  // Sign-In with Ethereum: comma-separated host[:port] values of the frontend(s) users sign in on
  SIWE_DOMAIN: z.string().default("localhost:3000"),
  // Chain indexer
  RPC_URL: z.string().url().optional(),
  DEPLOYMENTS_FILE: z.string().optional(),
  INDEXER_ENABLED: bool,
  INDEXER_START_BLOCK: z.coerce.number().int().min(0).default(0),
  INDEXER_CONFIRMATIONS: z.coerce.number().int().min(0).default(2),
  INDEXER_POLL_MS: z.coerce.number().int().min(100).default(4000),
  INDEXER_BATCH_BLOCKS: z.coerce.number().int().positive().default(2000),
  // /ready reports unhealthy when the indexer is this many blocks behind the chain head
  INDEXER_MAX_LAG_BLOCKS: z.coerce.number().int().positive().default(20),
  // Monitoring (all optional)
  SENTRY_DSN: z.string().url().optional(),
  ALERT_WEBHOOK_URL: z.string().url().optional(), // Slack/Discord incoming webhook for contract alerts
  // Escrows at or above these amounts (base units: wei / USDC 6-decimals) trigger an alert
  ALERT_LARGE_ESCROW_WEI: z.string().regex(/^\d+$/).optional(),
  ALERT_LARGE_ESCROW_USDC: z.string().regex(/^\d+$/).optional(),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).optional(),
});

export function loadEnv(source = process.env) {
  // Treat empty values (e.g. "SENTRY_DSN=" copied from .env.example) as unset.
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ""));
  const result = schema.safeParse(cleaned);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment — ${problems} (see backend/.env.example)`);
  }
  const env = result.data;
  if (env.INDEXER_ENABLED && (!env.RPC_URL || !env.DEPLOYMENTS_FILE)) {
    throw new Error("Invalid environment — INDEXER_ENABLED requires RPC_URL and DEPLOYMENTS_FILE");
  }
  return env;
}
