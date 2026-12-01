import fs from "fs";

/** Reads the file written by blockchain/scripts/deploy.js. Returns null if it doesn't exist yet. */
export function loadDeployment(file) {
  if (!file || !fs.existsSync(file)) return null;
  const d = JSON.parse(fs.readFileSync(file, "utf8"));
  const escrow = d.contracts?.SmartEscrow;
  if (!escrow?.address || !escrow?.abi) throw new Error(`${file} has no SmartEscrow address/abi`);
  return { chainId: d.chainId, address: escrow.address.toLowerCase(), abi: escrow.abi, usdc: d.usdc ?? null, deployBlock: d.deployBlock ?? 0 };
}
