// Randomized stateful test. Performs hundreds of random actions (valid or not) across many escrows,
// two assets and random time jumps, and after every step checks the core solvency invariant:
//
//   contract balance(asset) == Σ amount of open escrows(asset) + Σ withdrawable(asset)
//
// i.e. the contract always holds exactly what it owes — no more, no less.
const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

const SEEDS = (process.env.INVARIANT_SEEDS || "1,2,3").split(",").map(Number);
const STEPS = Number(process.env.INVARIANT_STEPS || 150);
const DAY = 86400n;
const OPEN = new Set([1, 2, 3]); // Funded, Delivered, Disputed

function rng(seed) {
  // mulberry32
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("SmartEscrow invariant: always solvent", function () {
  this.timeout(600_000);

  for (const seed of SEEDS) {
    it(`seed ${seed}: ${STEPS} random steps`, async function () {
      const rand = rng(seed);
      const pick = (arr) => arr[Math.floor(rand() * arr.length)];
      const signers = await ethers.getSigners();
      const [owner, arbiter] = signers;
      const users = signers.slice(2, 7);
      const escrow = await ethers.deployContract("SmartEscrow", [owner.address, arbiter.address, 250]);
      const usdc = await ethers.deployContract("MockERC20", ["USDC", "USDC", 6]);
      await escrow.setTokenAllowed(usdc, true);
      for (const u of users) {
        await usdc.mint(u, 10n ** 15n);
        await usdc.connect(u).approve(escrow, ethers.MaxUint256);
      }
      const assets = [ethers.ZeroAddress, await usdc.getAddress()];
      const everyone = [owner, arbiter, ...users];
      let ok = 0;

      async function check() {
        const count = await escrow.escrowCount();
        for (const a of assets) {
          let owed = 0n;
          for (let i = 1n; i <= count; i++) {
            const e = await escrow.getEscrow(i);
            if (e.token === a && OPEN.has(Number(e.status))) owed += e.amount;
          }
          for (const s of everyone) owed += await escrow.withdrawable(a, s);
          const bal = a === ethers.ZeroAddress ? await ethers.provider.getBalance(escrow) : await usdc.balanceOf(escrow);
          expect(bal, `asset ${a}`).to.equal(owed);
        }
      }

      for (let step = 0; step < STEPS; step++) {
        const count = await escrow.escrowCount();
        const id = count > 0n ? BigInt(1 + Math.floor(rand() * Number(count))) : 1n;
        const who = pick(everyone);
        const action = pick(["create", "create", "deliver", "release", "claim", "refund", "cancel", "dispute", "resolve", "withdraw", "warp"]);
        try {
          if (action === "create") {
            const s = pick(users);
            const r = pick(users.filter((u) => u !== s));
            const token = pick(assets);
            const amount = BigInt(1 + Math.floor(rand() * 1e6)) * 10n ** 9n;
            await escrow.connect(s).createEscrow(r, ethers.ZeroAddress, token, amount, BigInt(1 + Math.floor(rand() * 10)) * DAY, BigInt(1 + Math.floor(rand() * 5)) * DAY, {
              value: token === ethers.ZeroAddress ? amount : 0n,
            });
          } else if (action === "deliver") await escrow.connect(who).markDelivered(id);
          else if (action === "release") await escrow.connect(who).release(id);
          else if (action === "claim") await escrow.connect(who).claim(id);
          else if (action === "refund") await escrow.connect(who).refund(id);
          else if (action === "cancel") await escrow.connect(who).cancelByReceiver(id);
          else if (action === "dispute") await escrow.connect(who).dispute(id);
          else if (action === "resolve") await escrow.connect(pick([arbiter, owner, who])).resolve(id, Math.floor(rand() * 10_001));
          else if (action === "withdraw") await escrow.connect(who).withdraw(pick(assets));
          else if (action === "warp") await time.increase(BigInt(Math.floor(rand() * 12)) * DAY + 1n);
          ok++;
        } catch (err) {
          // Expected: random actions are often invalid. Anything other than a contract revert is a bug.
          if (!/reverted|custom error/i.test(err.message)) throw err;
        }
        await check();
      }
      expect(ok).to.be.greaterThan(STEPS / 5); // make sure the run actually exercised the contract
    });
  }
});
