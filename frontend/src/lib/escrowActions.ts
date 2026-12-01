// Mirrors the rules enforced by SmartEscrow.sol so the UI only offers actions that will succeed.
// The contract is still the authority: if this is ever wrong, the transaction reverts.

export const STATUS_NAMES = ["None", "Funded", "Delivered", "Disputed", "Released", "Refunded", "Resolved"] as const;
export type StatusName = (typeof STATUS_NAMES)[number];

export type Role = "sender" | "receiver" | "arbiter" | "none";

export type Action = "markDelivered" | "release" | "claim" | "refund" | "cancelByReceiver" | "dispute" | "resolve";

export interface EscrowTiming {
  status: StatusName;
  deliveryDeadline: bigint; // unix seconds
  reviewDeadline: bigint; // 0 until delivered
}

export function roleOf(e: { sender: string; receiver: string; arbiter: string }, account?: string | null): Role {
  if (!account) return "none";
  const a = account.toLowerCase();
  if (e.sender.toLowerCase() === a) return "sender";
  if (e.receiver.toLowerCase() === a) return "receiver";
  if (e.arbiter.toLowerCase() === a) return "arbiter";
  return "none";
}

export function availableActions(e: EscrowTiming, role: Role, now: bigint): Action[] {
  const beforeDelivery = now <= e.deliveryDeadline;
  const inReview = now <= e.reviewDeadline;
  const out: Action[] = [];

  if (e.status === "Funded") {
    if (role === "sender") {
      out.push("release");
      if (beforeDelivery) out.push("dispute");
      else out.push("refund");
    }
    if (role === "receiver") {
      if (beforeDelivery) out.push("markDelivered", "dispute");
      out.push("cancelByReceiver");
    }
  } else if (e.status === "Delivered") {
    if (role === "sender") {
      out.push("release");
      if (inReview) out.push("dispute");
    }
    if (role === "receiver") {
      if (inReview) out.push("dispute");
      else out.push("claim");
      out.push("cancelByReceiver");
    }
  } else if (e.status === "Disputed") {
    if (role === "arbiter") out.push("resolve");
  }
  return out;
}

export const ACTION_LABELS: Record<Action, { label: string; help: string; danger?: boolean }> = {
  markDelivered: { label: "Mark as delivered", help: "Starts the sender's review window." },
  release: { label: "Release payment", help: "Pays the receiver now." },
  claim: { label: "Claim payment", help: "The review window passed without a response." },
  refund: { label: "Refund me", help: "Nothing was delivered before the deadline." },
  cancelByReceiver: { label: "Cancel & return funds", help: "Gives the money back to the sender.", danger: true },
  dispute: { label: "Open dispute", help: "The arbiter will decide how to split the funds.", danger: true },
  resolve: { label: "Resolve dispute", help: "Split the funds between receiver and sender." },
};

/** What's happening right now, in one sentence, from the viewer's point of view. */
export function describeState(e: EscrowTiming, role: Role, now: bigint): string {
  switch (e.status) {
    case "Funded":
      if (now > e.deliveryDeadline) return "Delivery deadline passed without delivery — the sender can take a refund.";
      return role === "receiver" ? "Funds are locked. Deliver the work, then mark it delivered." : "Funds are locked, waiting for the receiver to deliver.";
    case "Delivered":
      if (now > e.reviewDeadline) return "Review window is over — the receiver can claim the payment.";
      return role === "sender" ? "Work was delivered. Release the payment or open a dispute before the review window ends." : "Work delivered, waiting for the sender to review.";
    case "Disputed":
      return role === "arbiter" ? "This escrow is in dispute and waiting for your decision." : "In dispute — waiting for the arbiter.";
    case "Released":
      return "Paid out to the receiver.";
    case "Refunded":
      return "Returned to the sender.";
    case "Resolved":
      return "Dispute resolved by the arbiter.";
    default:
      return "";
  }
}
