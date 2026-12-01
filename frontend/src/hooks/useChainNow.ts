import { useBlock } from "wagmi";

/**
 * "Now" according to the chain (latest block timestamp), which is what the contract compares deadlines
 * against. Falls back to the local clock until the first block arrives.
 */
export function useChainNow(): bigint {
  const { data } = useBlock({ watch: true });
  return data?.timestamp ?? BigInt(Math.floor(Date.now() / 1000));
}
