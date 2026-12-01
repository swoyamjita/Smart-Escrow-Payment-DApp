require("@nomicfoundation/hardhat-toolbox");
const { vars } = require("hardhat/config");

// Secrets live in Hardhat's config variables (stored outside the repo), never in files:
//   npx hardhat vars set DEPLOYER_PRIVATE_KEY
//   npx hardhat vars set ETHERSCAN_API_KEY      (Etherscan v2 key — also works for Basescan)
const accounts = vars.has("DEPLOYER_PRIVATE_KEY") ? [vars.get("DEPLOYER_PRIVATE_KEY")] : [];

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.24",
    settings: { optimizer: { enabled: true, runs: 200 } },
  },
  networks: {
    localhost: { url: process.env.RPC_URL || "http://127.0.0.1:8545" },
    baseSepolia: {
      url: vars.get("BASE_SEPOLIA_RPC_URL", "https://sepolia.base.org"),
      chainId: 84532,
      accounts,
    },
    base: {
      url: vars.get("BASE_RPC_URL", "https://mainnet.base.org"),
      chainId: 8453,
      accounts,
    },
  },
  etherscan: { apiKey: vars.get("ETHERSCAN_API_KEY", "") },
  sourcify: { enabled: true },
};
