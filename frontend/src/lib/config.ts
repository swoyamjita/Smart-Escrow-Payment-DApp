const env = import.meta.env;

export const config = {
  apiUrl: (env.VITE_API_URL || "http://localhost:5000").replace(/\/$/, ""),
  chainId: Number(env.VITE_CHAIN_ID || 31337),
  rpcUrl: env.VITE_RPC_URL || "http://127.0.0.1:8545",
  explorerUrl: (env.VITE_EXPLORER_URL || "").replace(/\/$/, ""),
  devWallet: env.VITE_ENABLE_DEV_WALLET === "true",
};

export const txUrl = (hash: string) => (config.explorerUrl ? `${config.explorerUrl}/tx/${hash}` : null);
export const addressUrl = (a: string) => (config.explorerUrl ? `${config.explorerUrl}/address/${a}` : null);
