import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useConnection } from "wagmi";
import { useAuth } from "../auth/AuthContext";
import { tokenInfo, useEscrowConfig } from "../hooks/useEscrowConfig";
import { api, type EscrowDoc, type Paged } from "../lib/api";
import { roleOf } from "../lib/escrowActions";
import { formatAmount } from "../lib/format";
import { Address, Card, Notice, StatusBadge } from "../components/ui";
import { WithdrawPanel } from "../components/WithdrawPanel";

const ROLES = [
  ["any", "All"],
  ["sender", "I'm paying"],
  ["receiver", "I'm being paid"],
  ["arbiter", "I'm arbitrating"],
] as const;

export function EscrowList() {
  const { session } = useAuth();
  const { address } = useConnection();
  const { data: cfg } = useEscrowConfig();
  const [role, setRole] = useState<(typeof ROLES)[number][0]>("any");
  const [page, setPage] = useState(1);

  const q = useQuery({
    queryKey: ["escrows", role, page, session?.token],
    queryFn: () => api<Paged<EscrowDoc>>(`/api/escrows?role=${role}&page=${page}&limit=20`, { token: session!.token }),
    enabled: Boolean(cfg),
    refetchInterval: 5000,
  });

  const total = q.data?.total ?? 0;
  return (
    <div className="stack">
      <div className="page-head">
        <h1>My escrows</h1>
        <Link className="btn" to="/escrows/new">
          New escrow
        </Link>
      </div>
      <WithdrawPanel />
      <Card
        actions={
          <div className="tabs" role="tablist">
            {ROLES.map(([value, label]) => (
              <button
                key={value}
                role="tab"
                aria-selected={role === value}
                className={role === value ? "tab active" : "tab"}
                onClick={() => {
                  setRole(value);
                  setPage(1);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        }
      >
        {q.isError && <Notice kind="error">{(q.error as Error).message}</Notice>}
        {q.isLoading && <p className="muted">Loading…</p>}
        {q.data && q.data.items.length === 0 && (
          <p className="muted">
            No escrows yet. New escrows show up here a few seconds after their transaction is confirmed.
          </p>
        )}
        {q.data && q.data.items.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>Job</th>
                <th>Counterparty</th>
                <th className="num">Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {q.data.items.map((e) => {
                const r = roleOf(e, address);
                const other = r === "sender" ? e.receiver : e.sender;
                const t = tokenInfo(e.token, cfg);
                return (
                  <tr key={e.escrowId}>
                    <td>
                      <Link to={`/escrows/${e.escrowId}`}>#{e.escrowId}</Link>
                    </td>
                    <td>
                      <Link to={`/escrows/${e.escrowId}`}>{e.metadata?.title || <span className="muted">Untitled</span>}</Link>
                      <div className="muted small">{r === "sender" ? "You pay" : r === "receiver" ? "You get paid" : "You arbitrate"}</div>
                    </td>
                    <td>
                      <Address value={other} />
                    </td>
                    <td className="num">{formatAmount(e.amount, t.decimals, t.symbol)}</td>
                    <td>
                      <StatusBadge status={e.status} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {total > 20 && (
          <div className="row pager">
            <button className="btn btn-ghost btn-sm" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </button>
            <span className="muted">
              Page {page} of {Math.ceil(total / 20)}
            </span>
            <button className="btn btn-ghost btn-sm" disabled={page * 20 >= total} onClick={() => setPage((p) => p + 1)}>
              Next
            </button>
          </div>
        )}
      </Card>
    </div>
  );
}
