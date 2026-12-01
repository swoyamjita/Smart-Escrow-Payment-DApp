import { describe, expect, it } from "vitest";
import { validateCreateForm, type CreateForm } from "./createForm";

const ME = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const BOB = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";
const ARB = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const base: CreateForm = { receiver: BOB, arbiter: "", asset: "ETH", amount: "0.5", deliveryDays: "7", reviewDays: "3", title: "", description: "" };

describe("validateCreateForm", () => {
  it("parses a valid ETH form", () => {
    const r = validateCreateForm(base, ME, 18);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.amount).toBe(500_000_000_000_000_000n);
      expect(r.value.deliverySeconds).toBe(7n * 86400n);
      expect(r.value.reviewSeconds).toBe(3n * 86400n);
      expect(r.value.arbiter).toBeNull();
    }
  });

  it("rejects paying yourself, bad addresses and a non-neutral arbiter", () => {
    const self = validateCreateForm({ ...base, receiver: ME.toLowerCase() }, ME, 18);
    expect(!self.ok && self.errors.receiver).toMatch(/yourself/);
    const bad = validateCreateForm({ ...base, receiver: "0x123" }, ME, 18);
    expect(!bad.ok && bad.errors.receiver).toBeTruthy();
    const arb = validateCreateForm({ ...base, arbiter: BOB }, ME, 18);
    expect(!arb.ok && arb.errors.arbiter).toMatch(/third party/);
    expect(validateCreateForm({ ...base, arbiter: ARB }, ME, 18).ok).toBe(true);
  });

  it("enforces amount rules and token decimals", () => {
    for (const amount of ["", "0", "-1", "abc", "1e5"]) expect(validateCreateForm({ ...base, amount }, ME, 18).ok).toBe(false);
    const usdc = validateCreateForm({ ...base, amount: "1.1234567" }, ME, 6);
    expect(!usdc.ok && usdc.errors.amount).toMatch(/6 decimal/);
    const ok = validateCreateForm({ ...base, amount: "12.34" }, ME, 6);
    expect(ok.ok && ok.value.amount).toBe(12_340_000n);
  });

  it("enforces the contract's duration limits", () => {
    for (const deliveryDays of ["0", "366", "1.5", ""]) expect(validateCreateForm({ ...base, deliveryDays }, ME, 18).ok).toBe(false);
    for (const reviewDays of ["0", "31"]) expect(validateCreateForm({ ...base, reviewDays }, ME, 18).ok).toBe(false);
    expect(validateCreateForm({ ...base, deliveryDays: "365", reviewDays: "30" }, ME, 18).ok).toBe(true);
  });
});
