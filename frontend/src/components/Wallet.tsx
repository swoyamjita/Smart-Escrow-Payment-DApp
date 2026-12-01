import { useState, type ReactNode } from "react";
import { useConnection, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { useAuth } from "../auth/AuthContext";
import { appChain } from "../lib/wagmi";
import { friendlyError } from "../lib/errors";
import { Address, Notice } from "./ui";

export function WalletButton() {
  const { address, isConnected, chainId } = useConnection();
  const { connectors, connect, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { session, logout } = useAuth();
  const [open, setOpen] = useState(false);

  if (isConnected && address) {
    return (
      <div className="wallet">
        {chainId !== appChain.id && <span className="badge badge-disputed">Wrong network</span>}
        <Address value={address} />
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => {
            disconnect();
            if (session?.user.walletAddress) logout();
          }}
        >
          Disconnect
        </button>
      </div>
    );
  }
  return (
    <div className="wallet">
      <button className="btn btn-sm" onClick={() => setOpen((o) => !o)} disabled={isPending}>
        {isPending ? "Connecting…" : "Connect wallet"}
      </button>
      {open && (
        <div className="menu" role="menu">
          {connectors.map((c) => (
            <button
              key={c.uid}
              role="menuitem"
              onClick={() => {
                connect({ connector: c });
                setOpen(false);
              }}
            >
              {c.id === "injected" ? "Browser wallet (MetaMask, Rabby…)" : c.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Renders children only once the user has a connected wallet on the right network AND is signed in
 * with that same wallet. Otherwise shows the next step to get there.
 */
export function RequireWalletSession({ children }: { children: ReactNode }) {
  const { address, isConnected, chainId } = useConnection();
  const { switchChain, isPending: switching } = useSwitchChain();
  const { session, walletSessionOk, signInWithEthereum, linkWallet } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const act = async (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  if (!isConnected) {
    return (
      <div className="gate">
        <h2>Connect your wallet</h2>
        <p>Escrows live on the blockchain, so you need a wallet to create or act on them.</p>
        <WalletButton />
      </div>
    );
  }
  if (chainId !== appChain.id) {
    return (
      <div className="gate">
        <h2>Wrong network</h2>
        <p>This app runs on {appChain.name}. Switch your wallet to continue.</p>
        <button className="btn" disabled={switching} onClick={() => switchChain({ chainId: appChain.id })}>
          Switch to {appChain.name}
        </button>
      </div>
    );
  }
  if (!walletSessionOk) {
    const passwordUserWithoutWallet = session && !session.user.walletAddress;
    return (
      <div className="gate">
        <h2>Sign in with your wallet</h2>
        <p>
          Sign a message (it's free and sends no transaction) to prove you own <Address value={address!} />.
        </p>
        <button className="btn" disabled={busy} onClick={() => act(signInWithEthereum)}>
          {busy ? "Check your wallet…" : "Sign in with Ethereum"}
        </button>
        {passwordUserWithoutWallet && (
          <>
            <span className="muted small">or, to use this wallet with your campus account</span>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act(linkWallet)}>
              Link this wallet to {session.user.username}
            </button>
          </>
        )}
        {error && <Notice kind="error">{error}</Notice>}
      </div>
    );
  }
  return <>{children}</>;
}
