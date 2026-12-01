import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useConnection, usePublicClient, useReadContract } from "wagmi";
import { erc20Abi, parseEventLogs } from "viem";
import { smartEscrowAbi } from "../abi/SmartEscrow";
import { useAuth } from "../auth/AuthContext";
import { ETH_TOKEN, tokenInfo, useEscrowConfig } from "../hooks/useEscrowConfig";
import { useTx } from "../hooks/useTx";
import { api, ApiError } from "../lib/api";
import { validateCreateForm, type CreateForm } from "../lib/createForm";
import { formatAmount, ZERO } from "../lib/format";
import { Card, Notice, TxStatus } from "../components/ui";

const INITIAL: CreateForm = { receiver: "", arbiter: "", asset: "ETH", amount: "", deliveryDays: "7", reviewDays: "3", title: "", description: "" };

async function waitForIndexed(id: bigint, token: string) {
  for (let i = 0; i < 20; i++) {
    try {
      return await api(`/api/escrows/${id}`, { token });
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) throw e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  return null;
}

export function CreateEscrow() {
  const { address } = useConnection();
  const { session } = useAuth();
  const { data: cfg } = useEscrowConfig();
  const client = usePublicClient();
  const tx = useTx();
  const navigate = useNavigate();
  const [form, setForm] = useState<CreateForm>(INITIAL);
  const [errors, setErrors] = useState<Partial<Record<keyof CreateForm, string>>>({});
  const [note, setNote] = useState<string | null>(null);

  const token = form.asset === "USDC" && cfg?.usdc ? tokenInfo(cfg.usdc, cfg) : ETH_TOKEN;
  // Per-escrow deposit cap for this currency (0 = no cap) — enforced by the contract during the guarded launch.
  const { data: cap } = useReadContract({
    address: cfg?.address,
    abi: smartEscrowAbi,
    functionName: "maxEscrowAmount",
    args: [token.address],
    query: { enabled: Boolean(cfg) },
  });
  const set = (k: keyof CreateForm) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setNote(null);
    if (!cfg || !address || !client) return;
    const v = validateCreateForm(form, address, token.decimals);
    if (!v.ok) return setErrors(v.errors);
    const p = v.value;
    if (cap && p.amount > cap) return setErrors({ amount: `Max ${formatAmount(cap, token.decimals, token.symbol)} per escrow for now` });
    setErrors({});

    try {
      if (token.address !== ZERO) {
        const allowance = await client.readContract({ address: token.address, abi: erc20Abi, functionName: "allowance", args: [address, cfg.address] });
        if (allowance < p.amount) {
          await tx.run(`Approve ${token.symbol}`, (write) =>
            write({ address: token.address, abi: erc20Abi, functionName: "approve", args: [cfg.address, p.amount] })
          );
        }
      }
      const receipt = await tx.run("Create escrow", (write) =>
        write({
          address: cfg.address,
          abi: smartEscrowAbi,
          functionName: "createEscrow",
          args: [p.receiver, p.arbiter ?? ZERO, token.address, p.amount, p.deliverySeconds, p.reviewSeconds],
          value: token.address === ZERO ? p.amount : 0n,
        })
      );
      const [created] = parseEventLogs({ abi: smartEscrowAbi, logs: receipt.logs, eventName: "EscrowCreated" });
      const id = created.args.id;

      if (form.title.trim()) {
        setNote("Escrow created. Saving the description…");
        const indexed = await waitForIndexed(id, session!.token);
        if (indexed) {
          await api(`/api/escrows/${id}/metadata`, {
            method: "PATCH",
            token: session!.token,
            body: { title: form.title.trim(), description: form.description.trim() },
          });
        }
      }
      navigate(`/escrows/${id}`);
    } catch {
      // the error is shown by <TxStatus>
    }
  }

  const err = (k: keyof CreateForm) => errors[k] && <span className="field-error">{errors[k]}</span>;

  return (
    <div className="stack narrow">
      <h1>New escrow</h1>
      <Card>
        <form className="form" onSubmit={submit} noValidate>
          <label>
            Job title <span className="muted">(only visible to the people in this escrow)</span>
            <input value={form.title} onChange={set("title")} placeholder="Logo design, 3 concepts" maxLength={120} />
            {err("title")}
          </label>
          <label>
            Description
            <textarea value={form.description} onChange={set("description")} rows={3} maxLength={2000} />
            {err("description")}
          </label>
          <label>
            Receiver's wallet address
            <input value={form.receiver} onChange={set("receiver")} placeholder="0x…" spellCheck={false} autoComplete="off" />
            {err("receiver")}
          </label>
          <div className="grid-2">
            <label>
              Currency
              <select value={form.asset} onChange={set("asset")}>
                <option value="ETH">ETH</option>
                {cfg?.usdc && <option value="USDC">USDC</option>}
              </select>
            </label>
            <label>
              Amount
              <input value={form.amount} onChange={set("amount")} inputMode="decimal" placeholder="0.5" />
              {cap ? <span className="muted small">Limit: {formatAmount(cap, token.decimals, token.symbol)} per escrow</span> : null}
              {err("amount")}
            </label>
          </div>
          <div className="grid-2">
            <label>
              Delivery deadline (days)
              <input type="number" min={1} max={365} value={form.deliveryDays} onChange={set("deliveryDays")} />
              {err("deliveryDays")}
            </label>
            <label>
              Your review window (days)
              <input type="number" min={1} max={30} value={form.reviewDays} onChange={set("reviewDays")} />
              {err("reviewDays")}
            </label>
          </div>
          <details>
            <summary>Advanced: choose an arbiter</summary>
            <label>
              Arbiter address <span className="muted">(empty = platform default)</span>
              <input value={form.arbiter} onChange={set("arbiter")} placeholder="0x…" spellCheck={false} />
              {err("arbiter")}
            </label>
          </details>
          <Notice>
            The receiver has {form.deliveryDays || "?"} day(s) to deliver. After they mark it delivered you have {form.reviewDays || "?"}{" "}
            day(s) to release or dispute — if you do nothing, they can claim the payment. If they don't deliver in time, you can take a
            refund.
          </Notice>
          <button className="btn" type="submit" disabled={tx.busy || !cfg}>
            {tx.busy ? "Working…" : `Lock ${form.amount || "funds"} ${token.symbol}`}
          </button>
          <TxStatus tx={tx} />
          {note && <Notice>{note}</Notice>}
        </form>
      </Card>
    </div>
  );
}
