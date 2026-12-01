import { useConnection, useReadContracts } from "wagmi";
import { useQueryClient } from "@tanstack/react-query";
import { smartEscrowAbi } from "../abi/SmartEscrow";
import { ETH_TOKEN, tokenInfo, useEscrowConfig } from "../hooks/useEscrowConfig";
import { useTx } from "../hooks/useTx";
import { formatAmount } from "../lib/format";
import { Card, TxStatus } from "./ui";

/** Money that has been settled to the connected wallet and is waiting to be withdrawn. */
export function WithdrawPanel() {
  const { address } = useConnection();
  const { data: cfg } = useEscrowConfig();
  const qc = useQueryClient();
  const tx = useTx();
  const tokens = cfg ? [ETH_TOKEN, ...(cfg.usdc ? [tokenInfo(cfg.usdc, cfg)] : [])] : [];

  const { data, refetch } = useReadContracts({
    contracts: tokens.map((t) => ({
      address: cfg?.address,
      abi: smartEscrowAbi,
      functionName: "withdrawable" as const,
      args: [t.address, address!] as const,
    })),
    query: { enabled: Boolean(cfg && address), refetchInterval: 5000 },
  });

  const owed = tokens.map((t, i) => ({ token: t, amount: (data?.[i]?.result as bigint | undefined) ?? 0n })).filter((x) => x.amount > 0n);
  if (!owed.length && tx.phase === "idle") return null;

  return (
    <Card title="Ready to withdraw">
      <p className="muted">Settled escrows are credited here. Withdraw to move the money into your wallet.</p>
      <ul className="withdraw-list">
        {owed.map(({ token, amount }) => (
          <li key={token.address}>
            <strong>{formatAmount(amount, token.decimals, token.symbol)}</strong>
            <button
              className="btn btn-sm"
              disabled={tx.busy}
              onClick={async () => {
                await tx.run(`Withdraw ${token.symbol}`, (write) =>
                  write({ address: cfg!.address, abi: smartEscrowAbi, functionName: "withdraw", args: [token.address] })
                );
                await refetch();
                qc.invalidateQueries({ queryKey: ["balance"] });
              }}
            >
              Withdraw
            </button>
          </li>
        ))}
      </ul>
      <TxStatus tx={tx} />
    </Card>
  );
}
