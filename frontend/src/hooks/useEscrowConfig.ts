import { useQuery } from "@tanstack/react-query";
import { api, type EscrowConfig } from "../lib/api";
import { ZERO } from "../lib/format";

export function useEscrowConfig() {
  return useQuery({
    queryKey: ["escrow-config"],
    queryFn: () => api<EscrowConfig>("/api/escrows/config"),
    staleTime: 60_000,
    retry: 1,
  });
}

export interface TokenInfo {
  address: `0x${string}`;
  symbol: string;
  decimals: number;
}

export const ETH_TOKEN: TokenInfo = { address: ZERO, symbol: "ETH", decimals: 18 };

/** Tokens the app knows how to display. USDC uses 6 decimals on every chain we support. */
export function tokenInfo(token: string, cfg?: EscrowConfig): TokenInfo {
  if (token.toLowerCase() === ZERO) return ETH_TOKEN;
  if (cfg?.usdc && token.toLowerCase() === cfg.usdc.toLowerCase()) return { address: cfg.usdc, symbol: "USDC", decimals: 6 };
  return { address: token as `0x${string}`, symbol: "tokens", decimals: 18 };
}
