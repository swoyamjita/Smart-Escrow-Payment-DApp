# Security policy

Smart Escrow holds other people's money, so security reports are our top priority.

## Reporting a vulnerability

**Please do not open a public GitHub issue.** Instead, report privately via
[GitHub Security Advisories](../../security/advisories/new) for this repository, or email
`security@<your-domain>` *(replace before launch)*.

Include what you found, steps to reproduce (a Hardhat test is ideal), and the impact. We aim to:

| Step | Target |
|---|---|
| Acknowledge your report | 2 business days |
| Initial assessment | 5 business days |
| Fix or mitigation for critical issues | as fast as possible; the owner multisig can pause new escrows immediately |

We won't take legal action against good-faith research that follows this policy: no privacy violations, no
service disruption, no accessing other users' funds or data beyond what's needed to demonstrate the issue,
and no public disclosure before a fix ships.

## Scope

| In scope | Out of scope |
|---|---|
| `blockchain/contracts/SmartEscrow.sol`, `CampusToken.sol` (deployed addresses in `blockchain/deployments/`) | Anything under `contracts/test/` (test mocks) |
| Backend API (`backend/`) | Third-party services (RPC providers, Sentry, wallets) |
| Frontend (`frontend/`) | Social engineering, physical attacks, DoS by volume |

## Bug bounty

Rewards will be published here before mainnet launch (see `docs/LAUNCH_CHECKLIST.md`). Suggested tiers, paid
in USDC and scaled to funds at risk: critical (loss or freezing of user funds) — up to 10% of funds at risk,
capped; high — fixed amount; medium/low — discretionary.
