import type { ReactNode } from "react";
import { addressUrl, txUrl } from "../lib/config";
import { shortAddress } from "../lib/format";
import type { TxState } from "../hooks/useTx";

export function StatusBadge({ status }: { status: string }) {
  return <span className={`badge badge-${status.toLowerCase()}`}>{status}</span>;
}

export function Address({ value, you }: { value: string; you?: boolean }) {
  const url = addressUrl(value);
  const text = shortAddress(value);
  return (
    <span className="address" title={value}>
      {url ? (
        <a href={url} target="_blank" rel="noreferrer">
          {text}
        </a>
      ) : (
        text
      )}
      {you && <span className="you">you</span>}
    </span>
  );
}

export function TxStatus({ tx }: { tx: TxState }) {
  if (tx.phase === "idle") return null;
  const link = tx.hash ? txUrl(tx.hash) : null;
  const msg = {
    wallet: "Confirm in your wallet…",
    pending: "Waiting for the transaction to be confirmed…",
    success: "Confirmed.",
    error: tx.error,
  }[tx.phase];
  return (
    <div className={`notice notice-${tx.phase === "error" ? "error" : tx.phase === "success" ? "success" : "info"}`} role="status">
      {tx.label && <strong>{tx.label}: </strong>}
      {msg}
      {link && (
        <>
          {" "}
          <a href={link} target="_blank" rel="noreferrer">
            View transaction
          </a>
        </>
      )}
    </div>
  );
}

export function Notice({ kind = "info", children }: { kind?: "info" | "error" | "success" | "warn"; children: ReactNode }) {
  return <div className={`notice notice-${kind}`}>{children}</div>;
}

export function Card({ title, children, actions }: { title?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="card">
      {(title || actions) && (
        <header className="card-head">
          {title && <h2>{title}</h2>}
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}
