import { describe, expect, it } from "vitest";
import { availableActions, describeState, roleOf, type EscrowTiming } from "./escrowActions";

const funded = (deliveryDeadline = 1000n): EscrowTiming => ({ status: "Funded", deliveryDeadline, reviewDeadline: 0n });
const delivered = (reviewDeadline = 2000n): EscrowTiming => ({ status: "Delivered", deliveryDeadline: 1000n, reviewDeadline });

describe("availableActions mirrors SmartEscrow rules", () => {
  it("Funded, before the deadline", () => {
    expect(availableActions(funded(), "sender", 500n)).toEqual(["release", "dispute"]);
    expect(availableActions(funded(), "receiver", 500n)).toEqual(["markDelivered", "dispute", "cancelByReceiver"]);
    expect(availableActions(funded(), "arbiter", 500n)).toEqual([]);
    expect(availableActions(funded(), "none", 500n)).toEqual([]);
  });

  it("Funded, exactly at the deadline is still 'before' (contract uses <=)", () => {
    expect(availableActions(funded(1000n), "receiver", 1000n)).toContain("markDelivered");
    expect(availableActions(funded(1000n), "sender", 1000n)).not.toContain("refund");
  });

  it("Funded, after the deadline: sender can refund, nobody can dispute or deliver", () => {
    expect(availableActions(funded(), "sender", 1001n)).toEqual(["release", "refund"]);
    expect(availableActions(funded(), "receiver", 1001n)).toEqual(["cancelByReceiver"]);
  });

  it("Delivered, during review", () => {
    expect(availableActions(delivered(), "sender", 1500n)).toEqual(["release", "dispute"]);
    expect(availableActions(delivered(), "receiver", 1500n)).toEqual(["dispute", "cancelByReceiver"]);
  });

  it("Delivered, after review: receiver can claim, sender can never refund", () => {
    expect(availableActions(delivered(), "receiver", 2001n)).toEqual(["claim", "cancelByReceiver"]);
    expect(availableActions(delivered(), "sender", 2001n)).toEqual(["release"]);
    expect(availableActions(delivered(), "sender", 99999n)).not.toContain("refund");
  });

  it("Disputed: only the arbiter acts", () => {
    const d: EscrowTiming = { status: "Disputed", deliveryDeadline: 1000n, reviewDeadline: 0n };
    expect(availableActions(d, "arbiter", 1n)).toEqual(["resolve"]);
    expect(availableActions(d, "sender", 1n)).toEqual([]);
    expect(availableActions(d, "receiver", 1n)).toEqual([]);
  });

  it("closed escrows have no actions", () => {
    for (const status of ["Released", "Refunded", "Resolved"] as const) {
      for (const role of ["sender", "receiver", "arbiter"] as const) {
        expect(availableActions({ status, deliveryDeadline: 0n, reviewDeadline: 0n }, role, 5n)).toEqual([]);
      }
    }
  });
});

describe("roleOf", () => {
  const e = { sender: "0xAAaa", receiver: "0xbbBB", arbiter: "0xCCcc" };
  it("matches case-insensitively", () => {
    expect(roleOf(e, "0xaaaa")).toBe("sender");
    expect(roleOf(e, "0xBBBB")).toBe("receiver");
    expect(roleOf(e, "0xcccc")).toBe("arbiter");
    expect(roleOf(e, "0xdddd")).toBe("none");
    expect(roleOf(e, undefined)).toBe("none");
  });
});

describe("describeState", () => {
  it("explains timeouts", () => {
    expect(describeState(funded(), "sender", 2000n)).toMatch(/refund/);
    expect(describeState(delivered(), "receiver", 3000n)).toMatch(/claim/);
  });
});
