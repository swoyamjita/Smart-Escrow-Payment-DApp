import { useCallback, useState } from "react";
import { usePublicClient, useWriteContract } from "wagmi";
import type { TransactionReceipt } from "viem";
import { friendlyError } from "../lib/errors";
import type { wagmiConfig } from "../lib/wagmi";

export type TxPhase = "idle" | "wallet" | "pending" | "success" | "error";

export interface TxState {
  phase: TxPhase;
  label?: string;
  hash?: `0x${string}`;
  error?: string;
}

type WriteContractAsync = ReturnType<typeof useWriteContract<typeof wagmiConfig>>["writeContractAsync"];

/**
 * Sends a contract write and tracks it: waiting for wallet → pending on chain → confirmed / failed.
 * Callers pass a function that calls the fully typed `write` (wagmi's writeContractAsync).
 */
export function useTx() {
  const { writeContractAsync } = useWriteContract();
  const client = usePublicClient();
  const [state, setState] = useState<TxState>({ phase: "idle" });

  const run = useCallback(
    async (label: string, send: (write: WriteContractAsync) => Promise<`0x${string}`>): Promise<TransactionReceipt> => {
      setState({ phase: "wallet", label });
      try {
        const hash = await send(writeContractAsync);
        setState({ phase: "pending", label, hash });
        const receipt = await client!.waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") throw new Error("The transaction failed on chain.");
        setState({ phase: "success", label, hash });
        return receipt;
      } catch (e) {
        setState((s) => ({ phase: "error", label, hash: s.hash, error: friendlyError(e) }));
        throw e;
      }
    },
    [writeContractAsync, client]
  );

  const reset = useCallback(() => setState({ phase: "idle" }), []);
  return { ...state, busy: state.phase === "wallet" || state.phase === "pending", run, reset };
}
