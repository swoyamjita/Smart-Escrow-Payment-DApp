import { config } from "./config";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown
  ) {
    super(message);
  }
}

export interface User {
  _id: string;
  username?: string;
  role: "individual" | "student" | "parent" | "admin";
  walletAddress?: string;
}

export type EscrowStatus = "Funded" | "Delivered" | "Disputed" | "Released" | "Refunded" | "Resolved";

export interface EscrowEvent {
  key: string;
  name: string;
  txHash: string;
  blockNumber: number;
  args: Record<string, string | number | boolean>;
}

export interface EscrowDoc {
  escrowId: number;
  sender: string;
  receiver: string;
  arbiter: string;
  token: string;
  amount: string;
  deliveryDeadline: string;
  reviewPeriodSeconds: number;
  reviewDeadline: string | null;
  disputedAt: string | null;
  arbiterFeeBps: number;
  status: EscrowStatus;
  events?: EscrowEvent[];
  metadata?: { title?: string; description?: string };
}

export interface EscrowConfig {
  chainId: number;
  address: `0x${string}`;
  usdc: `0x${string}` | null;
}

export interface Paged<T> {
  items: T[];
  page: number;
  limit: number;
  total?: number;
}

export interface CampusTx {
  _id: string;
  type: "TOPUP" | "CAMPUS_PAYMENT";
  amount: number;
  counterparty?: string;
  balanceAfter: number;
  createdAt: string;
}

export interface LinkedStudent {
  _id: string;
  balance: number;
  user: { _id: string; username: string };
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown; token?: string | null } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let res: Response;
  try {
    res = await fetch(config.apiUrl + path, {
      method: opts.method ?? "GET",
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch {
    throw new ApiError(0, "NETWORK", "Can't reach the server. Is the backend running?");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, data?.error?.code ?? `HTTP_${res.status}`, data?.error?.message ?? res.statusText, data?.error?.details);
  }
  return data as T;
}
