# Smart Escrow Payment DApp

An escrow ("digital locker") payment system: a sender locks funds for a service, and the receiver is paid once the work is confirmed. It also includes a campus token for student/parent payments.

> **Status: pre-audit — not for real funds.** Everything is built and tested, but the contract has not had an
> external security audit yet. Follow [`docs/LAUNCH_CHECKLIST.md`](docs/LAUNCH_CHECKLIST.md) before mainnet.

## Repository layout

| Folder | What it is |
|---|---|
| `blockchain/` | Hardhat project. `SmartEscrow.sol` (ETH/USDC escrow with arbiter) and `CampusToken.sol` (ERC-20) |
| `backend/` | Express 5 + Mongoose API: auth (password + Sign-In with Ethereum), chain indexer, escrow API, campus wallet |
| `frontend/` | React + wagmi/viem app: wallet sign-in, create/act on escrows, withdraw, campus wallet. See `frontend/README.md` |

## Quick start (Docker)

Requires Docker Desktop.

```bash
docker compose up --build              # MongoDB :27017, chain :8545, API :5000, app :3000 (indexer waits for contracts)
docker compose --profile tools run --rm -T deploy   # deploy contracts; the backend's indexer picks them up
curl http://127.0.0.1:5000/health      # -> {"status":"ok","chain":true}
# open http://localhost:3000 and use "Connect wallet → Dev wallet: Alice" (local test accounts, no MetaMask needed)
# port 3000 taken? run with FRONTEND_PORT=3100 docker compose up --build

# optional end-to-end check (needs `npm install` in blockchain/ and backend/ on the host)
cd blockchain && npm run smoke:local   # runs two escrows on chain
cd ../backend && npm run smoke:api     # signs in with Ethereum and lists them through the API
```

## Quick start (without Docker)

Requires Node 20+ and a MongoDB instance.

```bash
# contracts
cd blockchain
npm install
npm test                 # compile + run tests (unit + randomized invariant)
npm run coverage         # coverage report
npm run node             # local chain on :8545 (keep running)
npm run deploy:local     # in a second terminal

# frontend
cd frontend
cp .env.example .env     # set VITE_ENABLE_DEV_WALLET=true for local test wallets
npm install
npm run dev              # http://localhost:3000

# backend
cd backend
cp .env.example .env     # then set JWT_SECRET (32+ chars); set INDEXER_ENABLED=true to mirror the chain
npm install
npm test                 # integration tests (in-memory MongoDB + a real Hardhat chain)
npm run dev
```

## How the escrow works

```
Funded ──markDelivered──▶ Delivered ──release, or claim after review──▶ Released
  │                          │
  │ refund after deadline    └──dispute──▶ Disputed ──resolve──▶ Resolved
  ▼
Refunded   (also via cancelByReceiver from Funded or Delivered)
```

| Who | Can | When |
|---|---|---|
| Sender | `createEscrow` | Locks ETH or allow-listed USDC. Sets delivery time (1h–365d) and review period (1–30d) |
| Receiver | `markDelivered` | Before the delivery deadline. Starts the sender's review window |
| Sender | `release` | Any time while open |
| Receiver | `claim` | After the review window passes with no release or dispute |
| Sender | `refund` | Only if nothing was marked delivered by the deadline |
| Receiver | `cancelByReceiver` | Any time while open: returns the money to the sender |
| Either party | `dispute` | While the current window is still open |
| Arbiter | `resolve(id, receiverShareBps)` | Splits the funds and takes a fee (max 10%, fixed at creation) |
| Owner (multisig) | `resolve` | Only if the arbiter has been silent for 30 days. Takes no fee |
| Anyone owed money | `withdraw(token)` | Pull payments: works even when paused, and with smart-contract wallets |

Owner controls: token allow-list, default arbiter, arbiter fee for new escrows, and pausing **new** escrows.
Existing escrows and withdrawals can never be paused. Ownership transfers are two-step.

### Deploying

`npm run deploy:local` (or `hardhat run scripts/deploy.js --network <name>`) deploys both contracts and
writes addresses and ABIs to `blockchain/deployments/<network>.json`. On local chains it also deploys a
MockUSDC. Settings: `ESCROW_OWNER`, `DEFAULT_ARBITER`, `ARBITER_FEE_BPS`, `USDC_ADDRESS`.

## Environment variables (backend)

See `backend/.env.example`. The server validates them at startup and refuses to start with a clear message if one is wrong.

| Var | Required | Notes |
|---|---|---|
| `MONGO_URI` | yes | `mongodb://…` or `mongodb+srv://…` |
| `JWT_SECRET` | yes | 32+ random characters |
| `JWT_EXPIRES_IN` | no | default `1h` |
| `SENTRY_DSN`, `ALERT_WEBHOOK_URL`, `ALERT_LARGE_ESCROW_WEI/USDC`, `LOG_LEVEL` | no | monitoring — see `.env.example` |
| `INDEXER_MAX_LAG_BLOCKS` | no | `/ready` returns 503 beyond this lag; default 20 |
| `CORS_ORIGINS` | no | comma-separated frontend origins; default `http://localhost:3000` |
| `SIWE_DOMAIN` | no | host of the frontend users sign in on; default `localhost:3000` |
| `AUTH_RATE_LIMIT` | no | auth requests per 15 min per IP; default 20 |
| `TRUST_PROXY` | no | `true` behind a load balancer so rate limits see real client IPs |
| `INDEXER_ENABLED` | no | `true` to mirror SmartEscrow events into MongoDB |
| `RPC_URL`, `DEPLOYMENTS_FILE` | with indexer | chain RPC and the file written by `blockchain/scripts/deploy.js` |
| `INDEXER_CONFIRMATIONS` | no | blocks to wait before indexing (reorg safety); default 2 |
| `INDEXER_START_BLOCK`, `INDEXER_POLL_MS`, `INDEXER_BATCH_BLOCKS` | no | tuning |

`.env` files are git-ignored. Never commit secrets.

## API

All errors look like `{ "error": { "code", "message", "details?" } }`. Money in the campus wallet is an
integer in minor units (e.g. paise). Escrow amounts are on-chain `uint256` values as decimal strings.

**Auth** (`/api/auth`, rate-limited)

| Method | Path | Notes |
|---|---|---|
| POST | `/register` | `{ username, password (8+), role: individual \| student \| parent }`. `admin` can't be self-assigned |
| POST | `/login` | `{ username, password }` → `{ user, token }` |
| GET | `/me` | current user |
| POST | `/logout-all` | revokes every token issued to the user |
| GET | `/siwe/nonce` | single-use nonce (10 min) for Sign-In with Ethereum |
| POST | `/siwe/verify` | `{ message, signature }` (EIP-4361) → signs in or creates a wallet account |
| POST | `/wallet` | same body, with a Bearer token: links a wallet to a password account |

**Escrows** (`/api/escrows`): a read-only mirror of the chain, written only by the indexer

| Method | Path | Notes |
|---|---|---|
| GET | `/config` | `{ chainId, address, usdc }` for the frontend |
| GET | `/?role=sender\|receiver\|arbiter\|any&status=&page=&limit=` | escrows involving your linked wallet |
| GET | `/:escrowId` | full detail and event history. Parties and admins only |
| PATCH | `/:escrowId/metadata` | `{ title, description }`. Sender only |

Escrow actions themselves (create, deliver, release, dispute…) are signed by the user's wallet directly
against the contract. The backend never holds user keys.

**Campus wallet**

| Method | Path | Who |
|---|---|---|
| POST | `/api/parent/invites` | parent → one-time code (48h) |
| GET | `/api/parent/students` | parent |
| POST | `/api/parent/students/:id/topup` | parent, `{ amount }` ⚠️ simulated: production must credit only after a confirmed payment-provider webhook |
| GET | `/api/parent/students/:id/transactions` | parent |
| POST | `/api/student/link` | student, `{ code }` |
| GET | `/api/student/dashboard` | student |
| POST | `/api/student/pay` | student, `{ merchant, amount }` (atomic; can't double-spend) |
| GET | `/api/student/transactions` | student |

## Roadmap

- **Phase 0 — Make the repo honest and runnable** *(done)*: untrack `node_modules` and `.env`, remove template/dead code, fix env config, add Docker setup.
- **Phase 1 — Real escrow contract** *(done)*: delivery/dispute/arbiter flow, receiver protection, USDC support, pull payments, 100% line coverage, invariant tests, Slither clean. Milestone payments deferred.
- **Phase 2 — Backend indexes the chain** *(done)*: event indexer, Sign-In with Ethereum, zod validation, role security, rate limits, atomic campus wallet, 39 integration tests. Deferred: refresh tokens, Mongo transactions for the ledger, real payment-provider top-ups.
- **Phase 3 — Frontend** *(done)*: wallet connection + Sign-In with Ethereum, network switching, create/deliver/release/claim/refund/dispute/resolve/withdraw, campus wallet for parents and students. Deferred: email/push notifications, code-splitting the wallet bundle.
- **Phase 4 — Launch readiness** *(done in code)*: per-token deposit caps, Base Sepolia/Base deploy config with mainnet safety checks, GitHub Actions CI (tests, coverage gate, Slither, `npm audit`, Docker), readiness endpoint, JSON logs, Sentry, webhook alerts and an admin-action audit log. **The remaining steps are yours** — testnet deploy, external audit, mainnet: see [`docs/LAUNCH_CHECKLIST.md`](docs/LAUNCH_CHECKLIST.md), [`docs/AUDIT_SCOPE.md`](docs/AUDIT_SCOPE.md) and [`SECURITY.md`](SECURITY.md).
