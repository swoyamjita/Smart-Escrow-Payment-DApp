# Audit scope — SmartEscrow

Hand this to the auditors together with the exact commit hash to be audited.

## In scope

| File | Notes |
|---|---|
| `blockchain/contracts/SmartEscrow.sol` | Escrow, disputes, pull payments, admin controls |
| `blockchain/contracts/CampusToken.sol` | Small ERC-20 with role-based minting (not used by SmartEscrow) |

Compiler `0.8.24` (pinned), optimizer 200 runs, EVM `paris`. Dependencies: OpenZeppelin Contracts 5.x
(`Ownable2Step`, `Pausable`, `ReentrancyGuard`, `SafeERC20`, `ERC20`, `AccessControl`).
Target chain: Base (L2). Tokens: ETH and Circle USDC only (allow-listed).

## Roles and trust assumptions

| Role | Powers | Trust |
|---|---|---|
| Sender | create, release, refund after deadline (only if not delivered), dispute | untrusted |
| Receiver | mark delivered, claim after review window, cancel (refund sender), dispute | untrusted |
| Arbiter | split a **disputed** escrow, taking a fee fixed at creation (≤10%) | trusted per escrow (chosen by sender, or platform default) |
| Owner (multisig) | allow-list tokens, set caps, default arbiter, fee for new escrows, pause **new** escrows, resolve disputes after a 30-day arbiter timeout (no fee) | trusted; cannot touch funded escrows outside that timeout path, cannot block withdrawals |

## State machine

```
Funded ─markDelivered→ Delivered ─release / claim→ Released
Funded ─release→ Released
Funded ─refund (after deadline)→ Refunded
Funded|Delivered ─cancelByReceiver→ Refunded
Funded|Delivered ─dispute (window open)→ Disputed ─resolve→ Resolved
```

## Invariants (tested)

1. **Solvency:** for each asset, contract balance == Σ amount of open escrows + Σ `withdrawable`.
   Randomised stateful test: `test/SmartEscrow.invariant.js` (multi-seed, thousands of steps in CI).
2. Every escrow ends in exactly one terminal state; terminal escrows can't change.
3. A sender can never refund after the receiver marked delivery.
4. Nobody can block the other party's timeout path: disputes are only possible while the current window is open.
5. Withdrawals work while paused; one failing recipient can't block others (pull payments).
6. Caps and fee changes never affect existing escrows.

Tooling results at the time of writing: 95 Hardhat tests, 100% line / ~99% branch coverage on
SmartEscrow, Slither: no high/medium findings (timestamp comparisons are by design, day-scale windows).

## Known limitations / accepted risks — please challenge these

- **Timestamps:** validators can skew `block.timestamp` by seconds; windows are ≥ 1 hour so this is accepted.
- **USDC blacklist:** if Circle blacklists a recipient, their credited USDC can't be withdrawn (no `withdrawTo`).
  Funds stay accounted for. Consider whether a `withdrawTo` is desirable.
- **Arbiter trust:** a malicious arbiter can split a disputed escrow arbitrarily (bounded by the escrow amount).
- **Fee-on-transfer / rebasing tokens** are rejected at deposit; only allow-listed tokens are accepted.
- **Owner timeout resolution:** after 30 days of arbiter silence, the owner multisig can resolve. This is a
  trust assumption on the multisig.
- No upgradeability: fixes require a new deployment and migration of new escrows.

## Out of scope

`contracts/test/*` mocks, the backend and frontend (separate web-app review), deployment scripts
(but the safety checks in `scripts/lib/deployConfig.js` are worth a look).
