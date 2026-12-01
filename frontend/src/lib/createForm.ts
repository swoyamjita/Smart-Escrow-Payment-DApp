import { isAddress, parseUnits } from "viem";

export interface CreateForm {
  receiver: string;
  arbiter: string; // optional
  asset: "ETH" | "USDC";
  amount: string;
  deliveryDays: string;
  reviewDays: string;
  title: string;
  description: string;
}

export interface ParsedCreate {
  receiver: `0x${string}`;
  arbiter: `0x${string}` | null;
  amount: bigint;
  deliverySeconds: bigint;
  reviewSeconds: bigint;
}

const DAY = 86400n;

/** Validates the form with the same limits as the contract. Returns field errors or the parsed values. */
export function validateCreateForm(
  f: CreateForm,
  me: string,
  decimals: number
): { ok: true; value: ParsedCreate } | { ok: false; errors: Partial<Record<keyof CreateForm, string>> } {
  const errors: Partial<Record<keyof CreateForm, string>> = {};
  const self = me.toLowerCase();

  if (!isAddress(f.receiver.trim())) errors.receiver = "Enter a valid 0x address";
  else if (f.receiver.trim().toLowerCase() === self) errors.receiver = "You can't pay yourself";

  const arb = f.arbiter.trim();
  if (arb) {
    if (!isAddress(arb)) errors.arbiter = "Enter a valid 0x address, or leave empty for the default arbiter";
    else if ([self, f.receiver.trim().toLowerCase()].includes(arb.toLowerCase())) errors.arbiter = "The arbiter must be a third party";
  }

  let amount = 0n;
  const amt = f.amount.trim();
  const fraction = amt.split(".")[1] ?? "";
  if (!/^\d+(\.\d+)?$/.test(amt)) errors.amount = "Enter an amount, e.g. 0.5";
  else if (fraction.length > decimals) errors.amount = `At most ${decimals} decimal places`;
  else {
    amount = parseUnits(amt, decimals);
    if (amount <= 0n) errors.amount = "Amount must be more than 0";
  }

  const d = Number(f.deliveryDays);
  if (!Number.isInteger(d) || d < 1 || d > 365) errors.deliveryDays = "Between 1 and 365 days";
  const r = Number(f.reviewDays);
  if (!Number.isInteger(r) || r < 1 || r > 30) errors.reviewDays = "Between 1 and 30 days";
  if (f.title.trim().length > 120) errors.title = "120 characters max";
  if (f.description.trim().length > 2000) errors.description = "2000 characters max";

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      receiver: f.receiver.trim() as `0x${string}`,
      arbiter: arb ? (arb as `0x${string}`) : null,
      amount,
      deliverySeconds: BigInt(d) * DAY,
      reviewSeconds: BigInt(r) * DAY,
    },
  };
}
