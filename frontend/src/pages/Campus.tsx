import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthContext";
import { api, type CampusTx, type LinkedStudent, type Paged } from "../lib/api";
import { friendlyError } from "../lib/errors";
import { formatDate, formatPaise, rupeesToPaise } from "../lib/format";
import { Card, Notice } from "../components/ui";

export function Campus() {
  const { session, logout } = useAuth();
  const role = session?.user.role;
  if (role === "parent" || role === "student") {
    return (
      <div className="stack">
        <div className="page-head">
          <h1>Campus wallet</h1>
          <div className="row">
            <span className="muted">
              {session!.user.username} · {role}
            </span>
            <button className="btn btn-ghost btn-sm" onClick={logout}>
              Log out
            </button>
          </div>
        </div>
        {role === "parent" ? <ParentDashboard /> : <StudentDashboard />}
      </div>
    );
  }
  return (
    <div className="stack narrow">
      <h1>Campus wallet</h1>
      <p className="lead">Parents send allowance; students pay at campus shops. No crypto wallet needed.</p>
      {session && <Notice kind="info">You're signed in with a wallet account. Logging in here switches to your campus account.</Notice>}
      <AuthForms />
    </div>
  );
}

function AuthForms() {
  const { loginPassword, register } = useAuth();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"parent" | "student">("student");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === "login") await loginPassword(username, password);
      else await register(username, password, role);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      actions={
        <div className="tabs">
          <button className={mode === "login" ? "tab active" : "tab"} onClick={() => setMode("login")}>
            Log in
          </button>
          <button className={mode === "register" ? "tab active" : "tab"} onClick={() => setMode("register")}>
            Create account
          </button>
        </div>
      }
    >
      <form className="form" onSubmit={submit}>
        <label>
          Username
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required minLength={3} maxLength={32} />
        </label>
        <label>
          Password {mode === "register" && <span className="muted">(8+ characters)</span>}
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            required
            minLength={mode === "register" ? 8 : 1}
          />
        </label>
        {mode === "register" && (
          <fieldset className="radio-row">
            <legend>I am a</legend>
            <label>
              <input type="radio" checked={role === "student"} onChange={() => setRole("student")} /> Student
            </label>
            <label>
              <input type="radio" checked={role === "parent"} onChange={() => setRole("parent")} /> Parent
            </label>
          </fieldset>
        )}
        <button className="btn" disabled={busy}>
          {mode === "login" ? "Log in" : "Create account"}
        </button>
        {error && <Notice kind="error">{error}</Notice>}
      </form>
    </Card>
  );
}

function useToken() {
  return useAuth().session!.token;
}

function TxTable({ items }: { items: CampusTx[] }) {
  if (!items.length) return <p className="muted">No transactions yet.</p>;
  return (
    <table className="table">
      <thead>
        <tr>
          <th>When</th>
          <th>What</th>
          <th className="num">Amount</th>
          <th className="num">Balance after</th>
        </tr>
      </thead>
      <tbody>
        {items.map((t) => (
          <tr key={t._id}>
            <td>{formatDate(t.createdAt)}</td>
            <td>{t.type === "TOPUP" ? "Top-up from parent" : `Paid ${t.counterparty}`}</td>
            <td className={`num ${t.type === "TOPUP" ? "pos" : "neg"}`}>
              {t.type === "TOPUP" ? "+" : "−"}
              {formatPaise(t.amount)}
            </td>
            <td className="num">{formatPaise(t.balanceAfter)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ParentDashboard() {
  const token = useToken();
  const qc = useQueryClient();
  const students = useQuery({ queryKey: ["students"], queryFn: () => api<{ students: LinkedStudent[] }>("/api/parent/students", { token }) });
  const invite = useMutation({ mutationFn: () => api<{ code: string; expiresAt: string }>("/api/parent/invites", { method: "POST", token }) });
  const [selected, setSelected] = useState<string | null>(null);

  return (
    <>
      <Card title="Link a child">
        <p className="muted">Create a one-time code and give it to your child. They enter it in their campus wallet. It expires in 48 hours.</p>
        <button className="btn" disabled={invite.isPending} onClick={() => invite.mutate()}>
          Create invite code
        </button>
        {invite.data && (
          <Notice kind="success">
            Code: <code className="code">{invite.data.code}</code> (valid until {formatDate(invite.data.expiresAt)})
          </Notice>
        )}
        {invite.isError && <Notice kind="error">{friendlyError(invite.error)}</Notice>}
      </Card>
      <Card title="Your children">
        {students.isLoading && <p className="muted">Loading…</p>}
        {students.data?.students.length === 0 && <p className="muted">No linked children yet.</p>}
        <ul className="student-list">
          {students.data?.students.map((s) => (
            <li key={s._id} className={selected === s._id ? "selected" : ""}>
              <button className="linkish" onClick={() => setSelected(selected === s._id ? null : s._id)}>
                <strong>{s.user.username}</strong>
              </button>
              <span>{formatPaise(s.balance)}</span>
              <TopUpForm
                studentId={s._id}
                onDone={() => {
                  qc.invalidateQueries({ queryKey: ["students"] });
                  qc.invalidateQueries({ queryKey: ["student-tx", s._id] });
                }}
              />
            </li>
          ))}
        </ul>
      </Card>
      {selected && <StudentHistoryForParent studentId={selected} />}
    </>
  );
}

function TopUpForm({ studentId, onDone }: { studentId: string; onDone: () => void }) {
  const token = useToken();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: (amount: number) => api(`/api/parent/students/${studentId}/topup`, { method: "POST", token, body: { amount } }),
    onSuccess: () => {
      setValue("");
      onDone();
    },
    onError: (e) => setError(friendlyError(e)),
  });
  return (
    <form
      className="inline-form"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        const paise = rupeesToPaise(value);
        if (!paise) return setError("Enter an amount like 500 or 99.50");
        m.mutate(paise);
      }}
    >
      <input aria-label="Top-up amount in rupees" value={value} onChange={(e) => setValue(e.target.value)} placeholder="₹ amount" inputMode="decimal" />
      <button className="btn btn-sm" disabled={m.isPending}>
        Add money
      </button>
      {error && <span className="field-error">{error}</span>}
    </form>
  );
}

function StudentHistoryForParent({ studentId }: { studentId: string }) {
  const token = useToken();
  const q = useQuery({
    queryKey: ["student-tx", studentId],
    queryFn: () => api<Paged<CampusTx>>(`/api/parent/students/${studentId}/transactions?limit=50`, { token }),
  });
  return <Card title="Spending history">{q.data ? <TxTable items={q.data.items} /> : <p className="muted">Loading…</p>}</Card>;
}

function StudentDashboard() {
  const token = useToken();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["student-me"], queryFn: () => api<{ balance: number; linkedToParent: boolean }>("/api/student/dashboard", { token }) });
  const history = useQuery({ queryKey: ["my-tx"], queryFn: () => api<Paged<CampusTx>>("/api/student/transactions?limit=50", { token }) });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["student-me"] });
    qc.invalidateQueries({ queryKey: ["my-tx"] });
  };

  return (
    <>
      <Card title="Balance">
        <div className="amount-big">{me.data ? formatPaise(me.data.balance) : "…"}</div>
        {me.data && !me.data.linkedToParent && <LinkParentForm onDone={refresh} />}
      </Card>
      <PayForm onDone={refresh} />
      <Card title="History">{history.data ? <TxTable items={history.data.items} /> : <p className="muted">Loading…</p>}</Card>
    </>
  );
}

function LinkParentForm({ onDone }: { onDone: () => void }) {
  const token = useToken();
  const [code, setCode] = useState("");
  const m = useMutation({ mutationFn: () => api("/api/student/link", { method: "POST", token, body: { code } }), onSuccess: onDone });
  return (
    <form
      className="inline-form"
      onSubmit={(e) => {
        e.preventDefault();
        m.mutate();
      }}
    >
      <span className="muted">Not linked to a parent yet. Enter their invite code:</span>
      <input aria-label="Invite code" value={code} onChange={(e) => setCode(e.target.value)} required />
      <button className="btn btn-sm" disabled={m.isPending}>
        Link
      </button>
      {m.isError && <span className="field-error">{friendlyError(m.error)}</span>}
    </form>
  );
}

function PayForm({ onDone }: { onDone: () => void }) {
  const token = useToken();
  const [merchant, setMerchant] = useState("");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: (amount: number) => api<{ balance: number }>("/api/student/pay", { method: "POST", token, body: { merchant, amount } }),
    onSuccess: (r, amount) => {
      setOk(`Paid ${formatPaise(amount)} to ${merchant}. New balance ${formatPaise(r.balance)}.`);
      setMerchant("");
      setValue("");
      onDone();
    },
    onError: (e) => setError(friendlyError(e)),
  });
  return (
    <Card title="Pay a campus shop">
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          setOk(null);
          const paise = rupeesToPaise(value);
          if (!paise) return setError("Enter an amount like 120 or 45.50");
          m.mutate(paise);
        }}
      >
        <div className="grid-2">
          <label>
            Shop
            <input value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="Canteen" required maxLength={100} />
          </label>
          <label>
            Amount (₹)
            <input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" placeholder="120" />
          </label>
        </div>
        <button className="btn" disabled={m.isPending}>
          Pay
        </button>
        {error && <Notice kind="error">{error}</Notice>}
        {ok && <Notice kind="success">{ok}</Notice>}
      </form>
    </Card>
  );
}
