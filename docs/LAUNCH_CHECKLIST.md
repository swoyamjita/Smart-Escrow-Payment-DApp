# Launch checklist

Work through the stages in order. Don't skip the audit.

## 1. Testnet (Base Sepolia)

- [ ] Create a **Safe** multisig on Base Sepolia (e.g. 2-of-3) to act as owner. Pick an arbiter address.
- [ ] Store secrets outside the repo:
      `cd blockchain && npx hardhat vars set DEPLOYER_PRIVATE_KEY` (a fresh key used only for deploying) and
      `npx hardhat vars set ETHERSCAN_API_KEY`.
- [ ] Fund the deployer with Base Sepolia ETH from a faucet.
- [ ] Deploy, with caps from day one:
      ```
      ESCROW_OWNER=<safe> DEFAULT_ARBITER=<arbiter> MAX_ETH_PER_ESCROW=0.05 MAX_USDC_PER_ESCROW=100 VERIFY=true \
        npm run deploy:base-sepolia
      ```
- [ ] From the Safe, call `acceptOwnership()` on SmartEscrow. Check `owner()` is the Safe.
- [ ] Commit `blockchain/deployments/baseSepolia.json` (it's the backend's and auditors' record of addresses).
- [ ] Backend: `RPC_URL` = a paid RPC provider (Alchemy/QuickNode/Infura), `DEPLOYMENTS_FILE` =
      that file, `INDEXER_CONFIRMATIONS=3`, `INDEXER_ENABLED=true`, real `JWT_SECRET`, `CORS_ORIGINS` and
      `SIWE_DOMAIN` = your frontend host, `TRUST_PROXY=true` behind a load balancer.
- [ ] Frontend: build with `VITE_CHAIN_ID=84532`, `VITE_RPC_URL`, `VITE_API_URL`,
      `VITE_EXPLORER_URL=https://sepolia.basescan.org`, `VITE_ENABLE_DEV_WALLET=false`.
- [ ] Run a beta with real users on testnet. Collect bugs and UX feedback.

## 2. CI and monitoring

- [ ] Push to GitHub; confirm the `CI` workflow is green and make it a required check for `main`.
- [ ] Turn on Dependabot alerts and GitHub secret scanning.
- [ ] Uptime monitor (Better Stack, UptimeRobot…) on `GET /ready` — alerts on database down or indexer lag.
- [ ] `SENTRY_DSN` for backend errors.
- [ ] `ALERT_WEBHOOK_URL` (Slack/Discord): disputes, large escrows (`ALERT_LARGE_ESCROW_*`) and **every**
      admin action (pause, caps, ownership). An admin alert nobody expected = incident.
- [ ] Optional on-chain monitoring as a second, independent source: Tenderly or OpenZeppelin Monitor alerts
      on `Paused`, `OwnershipTransferStarted`, `TokenAllowed`, `MaxEscrowAmountSet`.
- [ ] MongoDB: managed (Atlas) with backups, and a replica set.

## 3. Security audit

- [ ] Freeze the contract code. Send `docs/AUDIT_SCOPE.md` + commit hash to 2–3 audit firms for quotes.
- [ ] Fix findings, get the fixes re-reviewed, publish the report in the repo.
- [ ] Publish `SECURITY.md` contact details and bug bounty amounts (Immunefi or self-hosted).
- [ ] Web app review / pentest of backend + frontend (auth, SIWE, campus wallet).

## 4. Mainnet (Base), guarded

- [ ] Mainnet Safe with hardware-wallet signers; a separate, rarely-used arbiter key or arbiter Safe.
- [ ] Deploy the **audited** commit. The script refuses unless every guard is set:
      ```
      CONFIRM_MAINNET=yes AUDITED=yes ESCROW_OWNER=<mainnet safe> DEFAULT_ARBITER=<arbiter> \
      MAX_ETH_PER_ESCROW=0.5 MAX_USDC_PER_ESCROW=1000 VERIFY=true npm run deploy:base
      ```
- [ ] Safe calls `acceptOwnership()`. Verify on Basescan: owner, caps, allow-listed USDC, fee, arbiter.
- [ ] Soft launch to a small group. Raise caps gradually via the Safe (`setMaxEscrowAmount`) as volume and
      confidence grow.

## Operations runbook

| Situation | Action |
|---|---|
| Suspected contract bug | Safe calls `pause()` — stops **new** escrows only; existing escrows and withdrawals keep working. Investigate, communicate, then `unpause()` or migrate to a fixed deployment. |
| Arbiter unresponsive | Escrows disputed for > 30 days can be resolved by the owner Safe (`resolve`, no fee). Rotate `setDefaultArbiter` for new escrows. |
| Arbiter key compromised | `setDefaultArbiter(new)` for new escrows; existing escrows keep their arbiter — contact affected users. |
| Deployer key leaked | It has no power after ownership transfer. Rotate anyway. |
| Indexer behind (`/ready` 503) | Check RPC provider limits/outage; the indexer resumes from its last block automatically. |
| JWT secret leaked | Rotate `JWT_SECRET` (logs everyone out). |

## Legal and compliance (not legal advice — get a lawyer)

- [ ] Does holding funds for others count as an escrow/payment service where you operate? In India, review
      RBI rules on payment aggregators/escrow, FEMA, and the PMLA reporting obligations for crypto (VDA)
      service providers (FIU-IND registration), plus 1% TDS / 30% tax on VDA transfers.
- [ ] Campus wallet: holding parents' rupees is a prepaid payment instrument (PPI) question — likely needs a
      licensed partner (bank/PPI issuer) and a payment gateway (Razorpay, UPI) with webhook-confirmed top-ups.
- [ ] Terms of service (arbiter role, fees, deadlines, what the platform can and can't do with funds),
      privacy policy, and DPDP Act 2023 compliance (students may be minors → verifiable parental consent).
- [ ] KYC requirements if you add fiat on/off-ramps or custody.

## Still deferred from earlier phases

- Refresh tokens (users re-sign-in hourly).
- MongoDB transactions for the campus ledger (needs a replica set — Atlas has one).
- Real payment-provider top-ups for the campus wallet (currently simulated).
- Email/push notifications.
