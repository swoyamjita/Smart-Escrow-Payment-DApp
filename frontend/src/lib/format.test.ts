import { describe, expect, it } from "vitest";
import { formatAmount, formatDuration, formatPaise, rupeesToPaise, sameAddress, shortAddress } from "./format";

describe("format", () => {
  it("formatAmount trims and groups", () => {
    expect(formatAmount(1_500_000_000_000_000_000n, 18, "ETH")).toBe("1.5 ETH");
    expect(formatAmount("100000000", 6, "USDC")).toBe("100 USDC");
    expect(formatAmount(1_234_567_890_000n, 6, "USDC")).toBe("1,234,567.89 USDC");
    expect(formatAmount(1n, 18, "ETH")).toBe("0 ETH");
  });

  it("rupeesToPaise only accepts positive amounts with up to 2 decimals", () => {
    expect(rupeesToPaise("500")).toBe(50000);
    expect(rupeesToPaise("99.5")).toBe(9950);
    expect(rupeesToPaise(" 0.01 ")).toBe(1);
    for (const bad of ["", "0", "0.00", "-5", "1.234", "abc", "1e3", "1,000"]) expect(rupeesToPaise(bad)).toBeNull();
  });

  it("formatPaise", () => {
    expect(formatPaise(123450)).toBe("₹1,234.50");
  });

  it("formatDuration", () => {
    expect(formatDuration(90061)).toBe("1d 1h");
    expect(formatDuration(3660)).toBe("1h 1m");
    expect(formatDuration(59)).toBe("0m");
  });

  it("addresses", () => {
    expect(shortAddress("0x1234567890abcdef1234567890abcdef12345678")).toBe("0x1234…5678");
    expect(sameAddress("0xAB", "0xab")).toBe(true);
    expect(sameAddress(null, "0xab")).toBe(false);
  });
});
