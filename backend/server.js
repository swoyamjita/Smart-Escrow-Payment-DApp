import "dotenv/config";
import { JsonRpcProvider } from "ethers";
import connectDB from "./config/db.js";
import { loadEnv } from "./config/env.js";
import { createApp } from "./app.js";
import { loadDeployment } from "./services/chain.js";
import { EscrowIndexer } from "./services/indexer.js";
import { createAlerter } from "./utils/alerts.js";
import { logger } from "./utils/logger.js";
import { initMonitoring, reportError } from "./utils/monitoring.js";

let env;
try {
  env = loadEnv();
} catch (err) {
  console.error(`❌ ${err.message}`);
  process.exit(1);
}

await initMonitoring(env);
process.on("unhandledRejection", (err) => reportError(err, { source: "unhandledRejection" }));

try {
  await connectDB(env.MONGO_URI);
} catch (err) {
  console.error("❌ MongoDB error:", err.message);
  process.exit(1);
}

const app = createApp(env, { chain: env.DEPLOYMENTS_FILE ? loadDeployment(env.DEPLOYMENTS_FILE) : null });
app.listen(env.PORT, () => logger.info(`Server running on port ${env.PORT}`));

// Start the indexer once the contracts have been deployed (the deployments file may appear later).
if (env.INDEXER_ENABLED) {
  const provider = new JsonRpcProvider(env.RPC_URL);
  let announced = false;
  const waitForDeployment = () => {
    const chain = loadDeployment(env.DEPLOYMENTS_FILE);
    if (!chain) {
      if (!announced) logger.info(`[indexer] waiting for ${env.DEPLOYMENTS_FILE} (deploy the contracts) ...`);
      announced = true;
      return setTimeout(waitForDeployment, 5000);
    }
    app.locals.chain = chain;
    const largeEscrowThresholds = {};
    if (env.ALERT_LARGE_ESCROW_WEI) largeEscrowThresholds["0x0000000000000000000000000000000000000000"] = BigInt(env.ALERT_LARGE_ESCROW_WEI);
    if (env.ALERT_LARGE_ESCROW_USDC && chain.usdc) largeEscrowThresholds[chain.usdc.toLowerCase()] = BigInt(env.ALERT_LARGE_ESCROW_USDC);
    const indexer = new EscrowIndexer({
      provider,
      ...chain,
      log: { info: (m) => logger.info(m), error: (m, e) => reportError(new Error(`${m} ${e ?? ""}`), { source: "indexer" }) },
      alert: createAlerter(env.ALERT_WEBHOOK_URL),
      largeEscrowThresholds,
      startBlock: env.INDEXER_START_BLOCK || chain.deployBlock, // default: the block the contract was deployed in
      confirmations: env.INDEXER_CONFIRMATIONS,
      batchBlocks: env.INDEXER_BATCH_BLOCKS,
      pollMs: env.INDEXER_POLL_MS,
    });
    logger.info(`[indexer] watching SmartEscrow ${chain.address} on chain ${chain.chainId}`);
    app.locals.indexer = indexer;
    indexer.start();
  };
  waitForDeployment();
}
