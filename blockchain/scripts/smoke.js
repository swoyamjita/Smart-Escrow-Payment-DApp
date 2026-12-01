// End-to-end smoke test against a running chain using deployments/<network>.json.
// Runs a full USDC escrow (create -> deliver -> release -> withdraw) and an ETH dispute.
const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");

async function main() {
  const dep = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployments", `${network.name}.json`)));
  const [, arbiter, sender, receiver] = await ethers.getSigners();
  const escrow = await ethers.getContractAt("SmartEscrow", dep.contracts.SmartEscrow.address);
  const usdc = await ethers.getContractAt("MockERC20", dep.usdc);
  const DAY = 86400n;
  const amt = ethers.parseUnits("100", 6);

  await (await usdc.mint(sender, amt)).wait();
  await (await usdc.connect(sender).approve(escrow, amt)).wait();
  await (await escrow.connect(sender).createEscrow(receiver, ethers.ZeroAddress, usdc, amt, 7n * DAY, 3n * DAY)).wait();
  const id = await escrow.escrowCount();
  await (await escrow.connect(receiver).markDelivered(id)).wait();
  await (await escrow.connect(sender).release(id)).wait();
  const before = await usdc.balanceOf(receiver);
  await (await escrow.connect(receiver).withdraw(usdc)).wait();
  const got = (await usdc.balanceOf(receiver)) - before;
  console.log(`USDC escrow #${id}: receiver withdrew ${ethers.formatUnits(got, 6)} USDC`);
  if (got !== amt) throw new Error("USDC payout mismatch");

  const one = ethers.parseEther("1");
  await (await escrow.connect(sender).createEscrow(receiver, ethers.ZeroAddress, ethers.ZeroAddress, one, 7n * DAY, 3n * DAY, { value: one })).wait();
  const id2 = await escrow.escrowCount();
  await (await escrow.connect(sender).dispute(id2)).wait();
  await (await escrow.connect(arbiter).resolve(id2, 6000)).wait();
  const r = await escrow.withdrawable(ethers.ZeroAddress, receiver);
  const s = await escrow.withdrawable(ethers.ZeroAddress, sender);
  const f = await escrow.withdrawable(ethers.ZeroAddress, arbiter);
  console.log(`ETH escrow #${id2} disputed and resolved 60/40: receiver ${ethers.formatEther(r)}, sender ${ethers.formatEther(s)}, arbiter fee ${ethers.formatEther(f)}`);
  if (r + s + f < one) throw new Error("ETH split mismatch");
  console.log("SMOKE OK");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
