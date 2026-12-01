// Builds and validates deployment settings. Kept separate from deploy.js so the safety rules are unit-tested.
const { parseEther, parseUnits, isAddress, getAddress } = require("ethers");

const DEV_CHAINS = new Set([31337, 1337]);
const MAINNET_CHAINS = new Set([8453]); // Base

// Circle's official USDC on each chain. Double-check against https://developers.circle.com/stablecoins/usdc-contract-addresses
const KNOWN_USDC = {
  84532: "0x036CbD53842c5426634e7929541eC2318f3dCF7e", // Base Sepolia
  8453: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", // Base
};

function addr(name, value) {
  if (!isAddress(value)) throw new Error(`${name} is not a valid address: ${value}`);
  return getAddress(value);
}

/**
 * @param {number} chainId
 * @param {string} deployer
 * @param {Record<string,string|undefined>} env
 * @param {string[]} devSigners  local accounts (dev chains only)
 */
function buildDeployConfig(chainId, deployer, env, devSigners = []) {
  const isDev = DEV_CHAINS.has(chainId);
  const isMainnet = MAINNET_CHAINS.has(chainId);

  const owner = env.ESCROW_OWNER ? addr("ESCROW_OWNER", env.ESCROW_OWNER) : deployer;
  const arbiterRaw = env.DEFAULT_ARBITER || (isDev ? devSigners[1] : undefined);
  if (!arbiterRaw) throw new Error("DEFAULT_ARBITER must be set on non-dev networks");
  const arbiter = addr("DEFAULT_ARBITER", arbiterRaw);

  const feeBps = Number(env.ARBITER_FEE_BPS ?? 200);
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 1000) throw new Error("ARBITER_FEE_BPS must be 0–1000");

  const usdc = env.USDC_ADDRESS ? addr("USDC_ADDRESS", env.USDC_ADDRESS) : KNOWN_USDC[chainId] ?? null;
  const maxEth = env.MAX_ETH_PER_ESCROW ? parseEther(env.MAX_ETH_PER_ESCROW) : 0n;
  const maxUsdc = env.MAX_USDC_PER_ESCROW ? parseUnits(env.MAX_USDC_PER_ESCROW, 6) : 0n;

  if (isMainnet) {
    const problems = [];
    if (env.CONFIRM_MAINNET !== "yes") problems.push("set CONFIRM_MAINNET=yes");
    if (owner.toLowerCase() === deployer.toLowerCase()) problems.push("ESCROW_OWNER must be a multisig, not the deployer key");
    if (arbiter.toLowerCase() === deployer.toLowerCase()) problems.push("DEFAULT_ARBITER must not be the deployer key");
    if (maxEth === 0n || (usdc && maxUsdc === 0n)) problems.push("set MAX_ETH_PER_ESCROW and MAX_USDC_PER_ESCROW (guarded launch)");
    if (env.AUDITED !== "yes") problems.push("set AUDITED=yes only after an external audit of this exact code");
    if (problems.length) throw new Error(`Refusing mainnet deploy:\n  - ${problems.join("\n  - ")}`);
  }

  return { isDev, isMainnet, owner, arbiter, feeBps, usdc, deployMockUsdc: isDev && !usdc, maxEth, maxUsdc };
}

module.exports = { buildDeployConfig, KNOWN_USDC };
