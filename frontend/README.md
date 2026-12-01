# Smart Escrow — frontend

React 19 + Vite + TypeScript, with [wagmi](https://wagmi.sh) / [viem](https://viem.sh) for wallets.

## Run

```bash
cp .env.example .env      # point it at your backend and chain
npm install
npm run dev               # http://localhost:3000 (must match the backend's CORS_ORIGINS / SIWE_DOMAIN)
```

With the Docker stack from the repo root, the app is at http://localhost:3000 (or `FRONTEND_PORT`).

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | dev server on :3000 |
| `npm test` | unit tests (escrow rules, form validation, formatting) |
| `npm run typecheck` | TypeScript |
| `npm run build` | production build into `dist/` |
| `npm run sync-abi` | re-copies the SmartEscrow ABI from `../blockchain/artifacts` after a contract change |

## How it fits together

- **Wallet sign-in**: connect a wallet → sign an EIP-4361 message → the backend returns a session token
  (kept in `sessionStorage`, valid for 1 hour).
- **Escrow actions** are signed by the user's wallet and sent straight to the contract. The backend never
  holds keys. Contract address and USDC address come from `GET /api/escrows/config` at runtime.
- **Escrow detail** reads status and deadlines from the chain (source of truth) and the description and
  history from the API (a few seconds behind). Buttons only appear for actions the contract will accept
  (`src/lib/escrowActions.ts` mirrors the contract rules and is unit-tested).
- **Campus wallet** uses username/password accounts (parents and students). No crypto wallet needed.

## Local dev wallets

`VITE_ENABLE_DEV_WALLET=true` adds "Dev wallet: Alice / Bob / Arbiter" to the connect menu. They use
Hardhat's publicly known test accounts, so you can click through the whole flow without MetaMask. This
only works against a local Hardhat node (chain 31337) and is ignored on any other chain.
