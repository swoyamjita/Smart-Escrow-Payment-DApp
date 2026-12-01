import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useConnection, useReadContract } from "wagmi";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { smartEscrowAbi } from "../abi/SmartEscrow";
import { useAuth } from "../auth/AuthContext";
import { tokenInfo, useEscrowConfig } from "../hooks/useEscrowConfig";
import { useChainNow } from "../hooks/useChainNow";
import { useTx } from "../hooks/useTx";
import { api, ApiError, type EscrowDoc } from "../lib/api";
import { ACTION_LABELS, availableActions, describeState, roleOf, STATUS_NAMES, type Action } from "../lib/escrowActions";
import { formatAmount, formatDate, formatDuration } from "../lib/format";
import { txUrl } from "../lib/config";
import { friendlyError } from "../lib/errors";
import { Address, Card, Notice, StatusBadge, TxStatus } from "../components/ui";
import { WithdrawPanel } from "../components/WithdrawPanel";

export function EscrowDetail() {
  const { id: idParam } = useParams();
  const id = /^\d+$/.test(idParam ?? "") ? BigInt(idParam!) : null;
  const { address } = useConnection();
  const { session } = useAuth();
  const { data: cfg } = useEscrowConfig();
  const now = useChainNow();
  const tx = useTx();
  const qc = useQueryClient();

  // On-chain state is the source of truth for status, deadlines and which buttons to show.
  const chain = useReadContract({
    address: cfg?.address,
    abi: smartEscrowAbi,
    functionName: "getEscrow",
    args: [id ?? 0n],
    query: { enabled: Boolean(cfg && id), refetchInterval: 5000 },
  });
  // The API adds the description and event history (it lags the chain by a few seconds).
  const doc = useQuery({
    queryKey: ["escrow", idParam, session?.token],
    queryFn: () => api<EscrowDoc>(`/api/escrows/${idParam}`, { token: session!.token }),
    enabled: Boolean(cfg && id),
    refetchInterval: 4000,
    retry: (n, e) => !(e instanceof ApiError && e.status === 403) && n < 2,
  });

  if (id === null) return <Notice kind="error">Invalid escrow id.</Notice>;
  if (chain.isLoading || !cfg) return <p className="muted">Loading…</p>;
  if (chain.isError) return <Notice kind="error">{friendlyError(chain.error)}</Notice>;
  const e = chain.data!;
  const status = STATUS_NAMES[e.status];
  if (status === "None") return <Notice kind="error">Escrow #{idParam} doesn't exist.</Notice>;

  const role = roleOf(e, address);
  const t = tokenInfo(e.token, cfg);
  const actions = availableActions({ status, deliveryDeadline: e.deliveryDeadline, reviewDeadline: e.reviewDeadline }, role, now);
  const fee = (e.amount * BigInt(e.arbiterFeeBps)) / 10_000n;

  async function act(action: Action, args?: { share?: number }) {
    const meta = ACTION_LABELS[action];
    if (meta.danger && !window.confirm(`${meta.label}? ${meta.help}`)) return;
    try {
      await tx.run(meta.label, (write) =>
        action === "resolve"
          ? write({ address: cfg!.address, abi: smartEscrowAbi, functionName: "resolve", args: [id!, args!.share!] })
          : write({ address: cfg!.address, abi: smartEscrowAbi, functionName: action, args: [id!] })
      );
    } catch {
      return;
    }
    await chain.refetch();
    qc.invalidateQueries({ queryKey: ["escrow", idParam] });
  }

  const timeLeft = (deadline: bigint) =>
    deadline > now ? `${formatDuration(Number(deadline - now))} left` : `ended ${formatDuration(Number(now - deadline))} ago`;

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <Link to="/escrows" className="muted small">
            ← My escrows
          </Link>
          <h1>
            {doc.data?.metadata?.title || `Escrow #${idParam}`} <StatusBadge status={status} />
          </h1>
        </div>
        <div className="amount-big">{formatAmount(e.amount, t.decimals, t.symbol)}</div>
      </div>

      <Notice kind={status === "Disputed" ? "warn" : "info"}>{describeState({ status, deliveryDeadline: e.deliveryDeadline, reviewDeadline: e.reviewDeadline }, role, now)}</Notice>

      {role === "none" && <Notice kind="warn">Your connected wallet isn't part of this escrow, so there's nothing you can do here.</Notice>}

      {actions.length > 0 && (
        <Card title="What you can do">
          <div className="actions">
            {actions
              .filter((a) => a !== "resolve")
              .map((a) => (
                <div key={a} className="action">
                  <button className={ACTION_LABELS[a].danger ? "btn btn-danger" : "btn"} disabled={tx.busy} onClick={() => act(a)}>
                    {ACTION_LABELS[a].label}
                  </button>
                  <span className="muted small">{ACTION_LABELS[a].help}</span>
                </div>
              ))}
          </div>
          {actions.includes("resolve") && <ResolveForm amount={e.amount} fee={fee} token={t} busy={tx.busy} onResolve={(share) => act("resolve", { share })} />}
          <TxStatus tx={tx} />
        </Card>
      )}

      {["Released", "Refunded", "Resolved"].includes(status) && <WithdrawPanel />}

      <div className="grid-2">
        <Card title="Details">
          <dl className="details">
            <dt>Sender (pays)</dt>
            <dd>
              <Address value={e.sender} you={role === "sender"} />
            </dd>
            <dt>Receiver (gets paid)</dt>
            <dd>
              <Address value={e.receiver} you={role === "receiver"} />
            </dd>
            <dt>Arbiter</dt>
            <dd>
              <Address value={e.arbiter} you={role === "arbiter"} /> <span className="muted small">fee {e.arbiterFeeBps / 100}% if disputed</span>
            </dd>
            <dt>Delivery deadline</dt>
            <dd>
              {formatDate(Number(e.deliveryDeadline) * 1000)} <span className="muted small">({timeLeft(e.deliveryDeadline)})</span>
            </dd>
            <dt>Review window</dt>
            <dd>
              {e.reviewDeadline > 0n ? (
                <>
                  until {formatDate(Number(e.reviewDeadline) * 1000)} <span className="muted small">({timeLeft(e.reviewDeadline)})</span>
                </>
              ) : (
                `${formatDuration(Number(e.reviewPeriod))} after delivery`
              )}
            </dd>
          </dl>
          {doc.data?.metadata?.description && <p className="description">{doc.data.metadata.description}</p>}
          {role === "sender" && doc.data && <MetadataEditor id={idParam!} doc={doc.data} />}
        </Card>
        <Card title="History">
          {doc.isError && (doc.error as ApiError).status === 404 && <p className="muted">Indexing… history appears in a few seconds.</p>}
          {doc.isError && (doc.error as ApiError).status !== 404 && <Notice kind="error">{(doc.error as Error).message}</Notice>}
          <ol className="timeline">
            {doc.data?.events?.map((ev) => {
              const link = txUrl(ev.txHash);
              return (
                <li key={ev.key}>
                  <strong>{EVENT_LABELS[ev.name] ?? ev.name}</strong>
                  {ev.name === "Resolved" && (
                    <span className="muted small">
                      {" "}
                      — receiver {formatAmount(String(ev.args.toReceiver), t.decimals, t.symbol)}, sender{" "}
                      {formatAmount(String(ev.args.toSender), t.decimals, t.symbol)}
                    </span>
                  )}
                  <div className="muted small">
                    block {ev.blockNumber}
                    {link && (
                      <>
                        {" · "}
                        <a href={link} target="_blank" rel="noreferrer">
                          tx
                        </a>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </Card>
      </div>
    </div>
  );
}

const EVENT_LABELS: Record<string, string> = {
  EscrowCreated: "Funds locked",
  Delivered: "Marked delivered",
  Released: "Payment released",
  Refunded: "Refunded to sender",
  Disputed: "Dispute opened",
  Resolved: "Dispute resolved",
};

function ResolveForm({
  amount,
  fee,
  token,
  busy,
  onResolve,
}: {
  amount: bigint;
  fee: bigint;
  token: { decimals: number; symbol: string };
  busy: boolean;
  onResolve: (shareBps: number) => void;
}) {
  const [pct, setPct] = useState(50);
  const distributable = amount - fee;
  const toReceiver = (distributable * BigInt(pct * 100)) / 10_000n;
  const toSender = distributable - toReceiver;
  return (
    <div className="resolve">
      <label>
        Receiver gets <strong>{pct}%</strong>
        <input type="range" min={0} max={100} step={1} value={pct} onChange={(ev) => setPct(Number(ev.target.value))} />
      </label>
      <p className="small">
        Receiver: {formatAmount(toReceiver, token.decimals, token.symbol)} · Sender: {formatAmount(toSender, token.decimals, token.symbol)} ·
        Your fee: {formatAmount(fee, token.decimals, token.symbol)}
      </p>
      <button className="btn" disabled={busy} onClick={() => window.confirm(`Resolve: ${pct}% to the receiver? This is final.`) && onResolve(pct * 100)}>
        Resolve dispute
      </button>
    </div>
  );
}

function MetadataEditor({ id, doc }: { id: string; doc: EscrowDoc }) {
  const { session } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(doc.metadata?.title ?? "");
  const [description, setDescription] = useState(doc.metadata?.description ?? "");
  const [error, setError] = useState<string | null>(null);
  if (!open)
    return (
      <button className="btn btn-ghost btn-sm" onClick={() => setOpen(true)}>
        Edit title & description
      </button>
    );
  return (
    <form
      className="form"
      onSubmit={async (ev) => {
        ev.preventDefault();
        try {
          await api(`/api/escrows/${id}/metadata`, { method: "PATCH", token: session!.token, body: { title, description } });
          qc.invalidateQueries({ queryKey: ["escrow", id] });
          setOpen(false);
        } catch (e) {
          setError(friendlyError(e));
        }
      }}
    >
      <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Title" required />
      <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={3} />
      <div className="row">
        <button className="btn btn-sm">Save</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {error && <Notice kind="error">{error}</Notice>}
    </form>
  );
}
