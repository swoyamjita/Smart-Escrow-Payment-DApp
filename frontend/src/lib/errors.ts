import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError } from "viem";
import { ApiError } from "./api";

const CONTRACT_ERRORS: Record<string, string> = {
  ZeroAddress: "An address is missing or zero.",
  InvalidParties: "Sender, receiver and arbiter must all be different addresses.",
  InvalidAmount: "The amount is invalid.",
  InvalidDuration: "Delivery time must be between 1 hour and 365 days.",
  InvalidReviewPeriod: "Review period must be between 1 and 30 days.",
  InvalidShare: "Share must be between 0% and 100%.",
  TokenNotAllowed: "This token isn't accepted.",
  AmountAboveCap: "That's above the current per-escrow limit for this currency.",
  UnsupportedTokenTransfer: "This token takes a fee on transfer and isn't supported.",
  EscrowNotFound: "That escrow doesn't exist.",
  WrongStatus: "The escrow is no longer in a state that allows this. Refresh to see the latest.",
  NotAuthorized: "Your wallet isn't allowed to do this for this escrow.",
  TooEarly: "Too early — the relevant deadline hasn't passed yet.",
  TooLate: "Too late — the window for this has closed.",
  NothingToWithdraw: "Nothing to withdraw.",
  EthTransferFailed: "The ETH transfer to your wallet failed.",
  EnforcedPause: "New escrows are temporarily paused.",
  ERC20InsufficientBalance: "Not enough tokens in your wallet.",
  ERC20InsufficientAllowance: "Token approval is too low.",
};

export function friendlyError(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof BaseError) {
    if (err.walk((e) => e instanceof UserRejectedRequestError)) return "You rejected the request in your wallet.";
    const revert = err.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName;
      if (name && CONTRACT_ERRORS[name]) return CONTRACT_ERRORS[name];
      if (name) return `Transaction rejected by the contract (${name}).`;
    }
    if (/insufficient funds/i.test(err.message)) return "Not enough ETH in your wallet to pay for this (including gas).";
    return err.shortMessage || err.message;
  }
  return err instanceof Error ? err.message : String(err);
}
