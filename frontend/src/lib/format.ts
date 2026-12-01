import { formatUnits } from "viem";

export const ZERO = "0x0000000000000000000000000000000000000000";

export const shortAddress = (a?: string | null) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "—");

export const sameAddress = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** Formats a token amount (bigint or decimal string) with up to `maxDecimals` fraction digits. */
export function formatAmount(amount: bigint | string, decimals: number, symbol: string, maxDecimals = 4): string {
  const s = formatUnits(BigInt(amount), decimals);
  const [whole, frac = ""] = s.split(".");
  const trimmed = frac.slice(0, maxDecimals).replace(/0+$/, "");
  const grouped = BigInt(whole).toLocaleString("en-US");
  return `${grouped}${trimmed ? "." + trimmed : ""} ${symbol}`;
}

/** "12.5" → 1250 (paise). Returns null for anything that isn't a positive amount with ≤2 decimals. */
export function rupeesToPaise(input: string): number | null {
  const s = input.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [r, p = ""] = s.split(".");
  const paise = Number(r) * 100 + Number(p.padEnd(2, "0"));
  return Number.isSafeInteger(paise) && paise > 0 ? paise : null;
}

export const formatPaise = (paise: number) =>
  `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m`;
}

export const formatDate = (d: Date | string | number) =>
  new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
