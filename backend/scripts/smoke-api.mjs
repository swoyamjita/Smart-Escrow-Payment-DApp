// Local end-to-end check: signs in with Ethereum as Hardhat account #2 (the sender used by
// blockchain/scripts/smoke.js) and lists that wallet's escrows from the API.
// Usage: node scripts/smoke-api.mjs [apiUrl]   — local dev only (uses a publicly known test key).
import { Wallet } from "ethers";
import { SiweMessage } from "siwe";

const API = process.argv[2] || "http://localhost:5000";
const HARDHAT_ACCOUNT_2 = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a";
const wallet = new Wallet(HARDHAT_ACCOUNT_2);

const json = async (res) => {
  const body = await res.json();
  if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(body)}`);
  return body;
};

const config = await json(await fetch(`${API}/api/escrows/config`));
const { nonce } = await json(await fetch(`${API}/api/auth/siwe/nonce`));
const message = new SiweMessage({
  domain: "localhost:3000",
  address: wallet.address,
  statement: "Sign in to Smart Escrow",
  uri: "http://localhost:3000",
  version: "1",
  chainId: config.chainId,
  nonce,
}).prepareMessage();
const { token } = await json(
  await fetch(`${API}/api/auth/siwe/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, signature: await wallet.signMessage(message) }),
  })
);
const list = await json(await fetch(`${API}/api/escrows`, { headers: { Authorization: `Bearer ${token}` } }));
console.log(`Signed in as ${wallet.address}; ${list.total} escrow(s):`);
for (const e of list.items) console.log(`  #${e.escrowId} ${e.status} amount=${e.amount} token=${e.token}`);
if (!list.total) process.exit(1);
console.log("API SMOKE OK");
