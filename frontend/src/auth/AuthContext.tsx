import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useConnection, useSignMessage } from "wagmi";
import { createSiweMessage } from "viem/siwe";
import { api, ApiError, type User } from "../lib/api";
import { appChain } from "../lib/wagmi";

interface Session {
  token: string;
  user: User;
}

interface AuthValue {
  session: Session | null;
  loading: boolean;
  /** True when signed in with the wallet that is currently connected. */
  walletSessionOk: boolean;
  signInWithEthereum: () => Promise<void>;
  linkWallet: () => Promise<void>;
  loginPassword: (username: string, password: string) => Promise<void>;
  register: (username: string, password: string, role: User["role"]) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);
const STORAGE_KEY = "smart-escrow.session";

// sessionStorage: the token disappears when the tab closes. Tokens also expire server-side after 1h.
function loadSession(): Session | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(loadSession);
  const [loading, setLoading] = useState(Boolean(session));
  const { address } = useConnection();
  const { signMessageAsync } = useSignMessage();

  const save = useCallback((s: Session | null) => {
    setSession(s);
    if (s) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    else sessionStorage.removeItem(STORAGE_KEY);
  }, []);

  // Re-validate a stored token on load (it may have expired or been revoked).
  useEffect(() => {
    const s = loadSession();
    if (!s) return;
    api<{ user: User }>("/api/auth/me", { token: s.token })
      .then(({ user }) => save({ token: s.token, user }))
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) save(null);
      })
      .finally(() => setLoading(false));
  }, [save]);

  const signedMessage = useCallback(async () => {
    if (!address) throw new Error("Connect a wallet first");
    const { nonce } = await api<{ nonce: string }>("/api/auth/siwe/nonce");
    const message = createSiweMessage({
      domain: window.location.host,
      address,
      statement: "Sign in to Smart Escrow",
      uri: window.location.origin,
      version: "1",
      chainId: appChain.id,
      nonce,
      issuedAt: new Date(),
    });
    const signature = await signMessageAsync({ message });
    return { message, signature };
  }, [address, signMessageAsync]);

  const signInWithEthereum = useCallback(async () => {
    const body = await signedMessage();
    save(await api<Session>("/api/auth/siwe/verify", { method: "POST", body }));
  }, [signedMessage, save]);

  const linkWallet = useCallback(async () => {
    if (!session) throw new Error("Log in first");
    const body = await signedMessage();
    const { user } = await api<{ user: User }>("/api/auth/wallet", { method: "POST", body, token: session.token });
    save({ token: session.token, user });
  }, [signedMessage, session, save]);

  const loginPassword = useCallback(
    async (username: string, password: string) => save(await api<Session>("/api/auth/login", { method: "POST", body: { username, password } })),
    [save]
  );

  const register = useCallback(
    async (username: string, password: string, role: User["role"]) =>
      save(await api<Session>("/api/auth/register", { method: "POST", body: { username, password, role } })),
    [save]
  );

  const logout = useCallback(() => save(null), [save]);

  const walletSessionOk = Boolean(session?.user.walletAddress && address && session.user.walletAddress === address.toLowerCase());

  const value = useMemo(
    () => ({ session, loading, walletSessionOk, signInWithEthereum, linkWallet, loginPassword, register, logout }),
    [session, loading, walletSessionOk, signInWithEthereum, linkWallet, loginPassword, register, logout]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
