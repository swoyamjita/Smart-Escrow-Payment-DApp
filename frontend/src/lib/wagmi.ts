import { createConfig, createConnector, http } from "wagmi";
import { injected, mock } from "wagmi/connectors";
import { defineChain, type Chain } from "viem";
import { base, baseSepolia, hardhat } from "viem/chains";
import { config } from "./config";

const KNOWN_CHAINS: Record<number, Chain> = { [hardhat.id]: hardhat, [baseSepolia.id]: baseSepolia, [base.id]: base };

export const appChain: Chain =
  KNOWN_CHAINS[config.chainId] ??
  defineChain({
    id: config.chainId,
    name: `Chain ${config.chainId}`,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [config.rpcUrl] } },
  });

/** Hardhat's publicly known test accounts. LOCAL DEV ONLY. #1 is the default arbiter in deploy.js. */
export const DEV_ACCOUNTS = [
  { name: "Dev wallet: Alice", address: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC" },
  { name: "Dev wallet: Bob", address: "0x90F79bf6EB2c4f870365E785982E1f101E93b906" },
  { name: "Dev wallet: Arbiter", address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" },
] as const;

// Each dev wallet is wagmi's mock connector for one Hardhat account; the local node signs for it.
const devWallet = (i: number) =>
  createConnector((cfg) => ({
    ...mock({ accounts: [DEV_ACCOUNTS[i].address], features: { reconnect: true } })(cfg),
    id: `dev-wallet-${i}`,
    name: DEV_ACCOUNTS[i].name,
  }));

const useDevWallets = config.devWallet && appChain.id === hardhat.id;

export const wagmiConfig = createConfig({
  chains: [appChain],
  connectors: [injected(), ...(useDevWallets ? DEV_ACCOUNTS.map((_, i) => devWallet(i)) : [])],
  transports: { [appChain.id]: http(config.rpcUrl) },
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
