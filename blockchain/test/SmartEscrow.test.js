const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time, loadFixture } = require("@nomicfoundation/hardhat-network-helpers");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");

const HOUR = 3600n;
const DAY = 86400n;
const ETH = ethers.ZeroAddress;
const ONE = ethers.parseEther("1");
const USDC = (n) => ethers.parseUnits(String(n), 6);
const FEE_BPS = 200n; // 2%

const S = { None: 0, Funded: 1, Delivered: 2, Disputed: 3, Released: 4, Refunded: 5, Resolved: 6 };

async function deployFixture() {
  const [owner, arbiter, sender, receiver, outsider, arbiter2] = await ethers.getSigners();
  const escrow = await ethers.deployContract("SmartEscrow", [owner.address, arbiter.address, FEE_BPS]);
  const usdc = await ethers.deployContract("MockERC20", ["USD Coin", "USDC", 6]);
  await escrow.setTokenAllowed(usdc, true);
  await usdc.mint(sender, USDC(1_000_000));
  await usdc.connect(sender).approve(escrow, ethers.MaxUint256);
  return { escrow, usdc, owner, arbiter, sender, receiver, outsider, arbiter2 };
}

// Creates an ETH escrow (or token escrow if opts.token) from `sender` to `receiver`.
async function create(f, opts = {}) {
  const {
    from = f.sender,
    receiver = f.receiver.address,
    arbiter = ETH,
    token = ETH,
    amount = ONE,
    delivery = 7n * DAY,
    review = 3n * DAY,
    value,
  } = opts;
  const v = value ?? (token === ETH ? amount : 0n);
  const tx = await f.escrow.connect(from).createEscrow(receiver, arbiter, token, amount, delivery, review, { value: v });
  await tx.wait();
  return await f.escrow.escrowCount();
}

describe("SmartEscrow", function () {
  describe("deployment", function () {
    it("stores owner, default arbiter and fee", async function () {
      const f = await loadFixture(deployFixture);
      expect(await f.escrow.owner()).to.equal(f.owner.address);
      expect(await f.escrow.defaultArbiter()).to.equal(f.arbiter.address);
      expect(await f.escrow.arbiterFeeBps()).to.equal(FEE_BPS);
    });

    it("rejects a fee above 10%", async function () {
      const [o, a] = await ethers.getSigners();
      const F = await ethers.getContractFactory("SmartEscrow");
      await expect(F.deploy(o.address, a.address, 1001)).to.be.revertedWithCustomError(F, "InvalidFee");
    });
  });

  describe("createEscrow", function () {
    it("locks ETH and records every field", async function () {
      const f = await loadFixture(deployFixture);
      const tx = f.escrow.connect(f.sender).createEscrow(f.receiver, ETH, ETH, ONE, 7n * DAY, 3n * DAY, { value: ONE });
      await expect(tx)
        .to.emit(f.escrow, "EscrowCreated")
        .withArgs(1, f.sender.address, f.receiver.address, f.arbiter.address, ETH, ONE, anyValue, 3n * DAY);
      await expect(tx).to.changeEtherBalances([f.sender, f.escrow], [-ONE, ONE]);

      const e = await f.escrow.getEscrow(1);
      expect(e.sender).to.equal(f.sender.address);
      expect(e.receiver).to.equal(f.receiver.address);
      expect(e.arbiter).to.equal(f.arbiter.address);
      expect(e.amount).to.equal(ONE);
      expect(e.deliveryDeadline).to.equal(BigInt(await time.latest()) + 7n * DAY);
      expect(e.arbiterFeeBps).to.equal(FEE_BPS);
      expect(e.status).to.equal(S.Funded);
    });

    it("locks an allow-listed ERC-20 (USDC)", async function () {
      const f = await loadFixture(deployFixture);
      const tx = f.escrow.connect(f.sender).createEscrow(f.receiver, ETH, f.usdc, USDC(250), DAY, DAY);
      await expect(tx).to.changeTokenBalances(
        f.usdc,
        [f.sender, f.escrow],
        [-USDC(250), USDC(250)]
      );
    });

    it("uses a custom arbiter when given", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f, { arbiter: f.arbiter2.address });
      expect((await f.escrow.getEscrow(id)).arbiter).to.equal(f.arbiter2.address);
    });

    it("increments ids", async function () {
      const f = await loadFixture(deployFixture);
      expect(await create(f)).to.equal(1n);
      expect(await create(f)).to.equal(2n);
    });

    describe("rejects bad input", function () {
      it("zero receiver", async function () {
        const f = await loadFixture(deployFixture);
        await expect(create(f, { receiver: ETH })).to.be.revertedWithCustomError(f.escrow, "ZeroAddress");
      });

      it("no arbiter at all", async function () {
        const [o, , s, r] = await ethers.getSigners();
        const esc = await ethers.deployContract("SmartEscrow", [o.address, ETH, 0]);
        await expect(
          esc.connect(s).createEscrow(r, ETH, ETH, ONE, DAY, DAY, { value: ONE })
        ).to.be.revertedWithCustomError(esc, "ZeroAddress");
      });

      it("sender == receiver", async function () {
        const f = await loadFixture(deployFixture);
        await expect(create(f, { receiver: f.sender.address })).to.be.revertedWithCustomError(f.escrow, "InvalidParties");
      });

      it("arbiter == sender", async function () {
        const f = await loadFixture(deployFixture);
        await expect(create(f, { arbiter: f.sender.address })).to.be.revertedWithCustomError(f.escrow, "InvalidParties");
      });

      it("arbiter == receiver", async function () {
        const f = await loadFixture(deployFixture);
        await expect(create(f, { arbiter: f.receiver.address })).to.be.revertedWithCustomError(f.escrow, "InvalidParties");
      });

      it("zero amount", async function () {
        const f = await loadFixture(deployFixture);
        await expect(create(f, { amount: 0n })).to.be.revertedWithCustomError(f.escrow, "InvalidAmount");
      });

      it("msg.value != amount for ETH", async function () {
        const f = await loadFixture(deployFixture);
        await expect(create(f, { amount: ONE, value: ONE - 1n })).to.be.revertedWithCustomError(f.escrow, "InvalidAmount");
      });

      it("ETH sent with a token escrow", async function () {
        const f = await loadFixture(deployFixture);
        await expect(
          create(f, { token: await f.usdc.getAddress(), amount: USDC(1), value: 1n })
        ).to.be.revertedWithCustomError(f.escrow, "InvalidAmount");
      });

      it("token not allow-listed", async function () {
        const f = await loadFixture(deployFixture);
        const other = await ethers.deployContract("MockERC20", ["X", "X", 18]);
        await expect(create(f, { token: await other.getAddress() })).to.be.revertedWithCustomError(f.escrow, "TokenNotAllowed");
      });

      it("fee-on-transfer token", async function () {
        const f = await loadFixture(deployFixture);
        const fot = await ethers.deployContract("FeeOnTransferToken");
        await f.escrow.setTokenAllowed(fot, true);
        await fot.mint(f.sender, ONE);
        await fot.connect(f.sender).approve(f.escrow, ONE);
        await expect(create(f, { token: await fot.getAddress(), amount: ONE })).to.be.revertedWithCustomError(
          f.escrow,
          "UnsupportedTokenTransfer"
        );
      });

      for (const [name, delivery] of [
        ["delivery duration 0", 0n],
        ["delivery duration under 1 hour", HOUR - 1n],
        ["delivery duration over 365 days", 366n * DAY],
        ["delivery duration near uint64 max", 2n ** 64n - 1n],
      ]) {
        it(name, async function () {
          const f = await loadFixture(deployFixture);
          await expect(create(f, { delivery })).to.be.revertedWithCustomError(f.escrow, "InvalidDuration");
        });
      }

      for (const [name, review] of [
        ["review period under 1 day", DAY - 1n],
        ["review period over 30 days", 31n * DAY],
      ]) {
        it(name, async function () {
          const f = await loadFixture(deployFixture);
          await expect(create(f, { review })).to.be.revertedWithCustomError(f.escrow, "InvalidReviewPeriod");
        });
      }

      it("while paused", async function () {
        const f = await loadFixture(deployFixture);
        await f.escrow.pause();
        await expect(create(f)).to.be.revertedWithCustomError(f.escrow, "EnforcedPause");
      });
    });
  });

  describe("markDelivered", function () {
    it("starts the review window", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await expect(f.escrow.connect(f.receiver).markDelivered(id)).to.emit(f.escrow, "Delivered");
      const e = await f.escrow.getEscrow(id);
      expect(e.status).to.equal(S.Delivered);
      expect(e.reviewDeadline).to.equal(BigInt(await time.latest()) + 3n * DAY);
    });

    it("only the receiver", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await expect(f.escrow.connect(f.sender).markDelivered(id)).to.be.revertedWithCustomError(f.escrow, "NotAuthorized");
    });

    it("not after the delivery deadline", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await time.increaseTo((await f.escrow.getEscrow(id)).deliveryDeadline + 1n);
      await expect(f.escrow.connect(f.receiver).markDelivered(id)).to.be.revertedWithCustomError(f.escrow, "TooLate");
    });

    it("not twice", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await f.escrow.connect(f.receiver).markDelivered(id);
      await expect(f.escrow.connect(f.receiver).markDelivered(id)).to.be.revertedWithCustomError(f.escrow, "WrongStatus");
    });

    it("unknown id", async function () {
      const f = await loadFixture(deployFixture);
      await expect(f.escrow.connect(f.receiver).markDelivered(99)).to.be.revertedWithCustomError(f.escrow, "EscrowNotFound");
    });
  });

  describe("release", function () {
    for (const delivered of [false, true]) {
      it(`sender releases from ${delivered ? "Delivered" : "Funded"}`, async function () {
        const f = await loadFixture(deployFixture);
        const id = await create(f);
        if (delivered) await f.escrow.connect(f.receiver).markDelivered(id);
        await expect(f.escrow.connect(f.sender).release(id)).to.emit(f.escrow, "Released").withArgs(id, f.sender.address);
        expect((await f.escrow.getEscrow(id)).status).to.equal(S.Released);
        expect(await f.escrow.withdrawable(ETH, f.receiver)).to.equal(ONE);
      });
    }

    it("only the sender", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await expect(f.escrow.connect(f.receiver).release(id)).to.be.revertedWithCustomError(f.escrow, "NotAuthorized");
    });

    it("not twice", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await f.escrow.connect(f.sender).release(id);
      await expect(f.escrow.connect(f.sender).release(id)).to.be.revertedWithCustomError(f.escrow, "WrongStatus");
    });
  });

  describe("claim (receiver protection)", function () {
    it("receiver claims after the sender ignores the review window", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await f.escrow.connect(f.receiver).markDelivered(id);
      await time.increaseTo((await f.escrow.getEscrow(id)).reviewDeadline + 1n);
      await expect(f.escrow.connect(f.receiver).claim(id)).to.emit(f.escrow, "Released").withArgs(id, f.receiver.address);
      expect(await f.escrow.withdrawable(ETH, f.receiver)).to.equal(ONE);
    });

    it("not during the review window", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await f.escrow.connect(f.receiver).markDelivered(id);
      await expect(f.escrow.connect(f.receiver).claim(id)).to.be.revertedWithCustomError(f.escrow, "TooEarly");
    });

    it("not before delivery", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await expect(f.escrow.connect(f.receiver).claim(id)).to.be.revertedWithCustomError(f.escrow, "WrongStatus");
    });

    it("only the receiver", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await f.escrow.connect(f.receiver).markDelivered(id);
      await time.increase(4n * DAY);
      await expect(f.escrow.connect(f.outsider).claim(id)).to.be.revertedWithCustomError(f.escrow, "NotAuthorized");
    });
  });

  describe("refund", function () {
    it("sender is refunded if nothing was delivered by the deadline", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await time.increaseTo((await f.escrow.getEscrow(id)).deliveryDeadline + 1n);
      await expect(f.escrow.connect(f.sender).refund(id)).to.emit(f.escrow, "Refunded").withArgs(id, f.sender.address);
      expect(await f.escrow.withdrawable(ETH, f.sender)).to.equal(ONE);
    });

    it("not before the deadline", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await expect(f.escrow.connect(f.sender).refund(id)).to.be.revertedWithCustomError(f.escrow, "TooEarly");
    });

    it("not once the work is marked delivered, even after the deadline", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await f.escrow.connect(f.receiver).markDelivered(id);
      await time.increase(30n * DAY);
      await expect(f.escrow.connect(f.sender).refund(id)).to.be.revertedWithCustomError(f.escrow, "WrongStatus");
    });

    it("only the sender", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await time.increase(8n * DAY);
      await expect(f.escrow.connect(f.outsider).refund(id)).to.be.revertedWithCustomError(f.escrow, "NotAuthorized");
    });
  });

  describe("cancelByReceiver", function () {
    for (const delivered of [false, true]) {
      it(`receiver returns funds from ${delivered ? "Delivered" : "Funded"}`, async function () {
        const f = await loadFixture(deployFixture);
        const id = await create(f);
        if (delivered) await f.escrow.connect(f.receiver).markDelivered(id);
        await expect(f.escrow.connect(f.receiver).cancelByReceiver(id))
          .to.emit(f.escrow, "Refunded")
          .withArgs(id, f.receiver.address);
        expect(await f.escrow.withdrawable(ETH, f.sender)).to.equal(ONE);
      });
    }

    it("only the receiver", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await expect(f.escrow.connect(f.sender).cancelByReceiver(id)).to.be.revertedWithCustomError(f.escrow, "NotAuthorized");
    });

    it("not after release", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await f.escrow.connect(f.sender).release(id);
      await expect(f.escrow.connect(f.receiver).cancelByReceiver(id)).to.be.revertedWithCustomError(f.escrow, "WrongStatus");
    });
  });

  describe("dispute", function () {
    it("sender disputes during review", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await f.escrow.connect(f.receiver).markDelivered(id);
      await expect(f.escrow.connect(f.sender).dispute(id)).to.emit(f.escrow, "Disputed").withArgs(id, f.sender.address);
      const e = await f.escrow.getEscrow(id);
      expect(e.status).to.equal(S.Disputed);
      expect(e.disputedAt).to.equal(await time.latest());
    });

    it("receiver disputes before delivery deadline", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await expect(f.escrow.connect(f.receiver).dispute(id)).to.emit(f.escrow, "Disputed");
    });

    it("not after the delivery deadline (sender's refund can't be blocked)", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await time.increase(8n * DAY);
      await expect(f.escrow.connect(f.receiver).dispute(id)).to.be.revertedWithCustomError(f.escrow, "TooLate");
    });

    it("not after the review deadline (receiver's claim can't be blocked)", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await f.escrow.connect(f.receiver).markDelivered(id);
      await time.increase(4n * DAY);
      await expect(f.escrow.connect(f.sender).dispute(id)).to.be.revertedWithCustomError(f.escrow, "TooLate");
    });

    it("outsiders cannot dispute", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await expect(f.escrow.connect(f.outsider).dispute(id)).to.be.revertedWithCustomError(f.escrow, "NotAuthorized");
    });

    it("not twice / not on closed escrows", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await f.escrow.connect(f.sender).dispute(id);
      await expect(f.escrow.connect(f.receiver).dispute(id)).to.be.revertedWithCustomError(f.escrow, "WrongStatus");
      await expect(f.escrow.connect(f.sender).release(id)).to.be.revertedWithCustomError(f.escrow, "WrongStatus");
      await expect(f.escrow.connect(f.receiver).cancelByReceiver(id)).to.be.revertedWithCustomError(f.escrow, "WrongStatus");
    });
  });

  describe("resolve", function () {
    async function disputed(f, opts) {
      const id = await create(f, opts);
      await f.escrow.connect(f.sender).dispute(id);
      return id;
    }

    it("arbiter splits 70/30 and takes the snapshotted fee", async function () {
      const f = await loadFixture(deployFixture);
      const id = await disputed(f);
      const fee = (ONE * FEE_BPS) / 10_000n;
      const toReceiver = ((ONE - fee) * 7000n) / 10_000n;
      const toSender = ONE - fee - toReceiver;
      await expect(f.escrow.connect(f.arbiter).resolve(id, 7000))
        .to.emit(f.escrow, "Resolved")
        .withArgs(id, f.arbiter.address, toReceiver, toSender, fee);
      expect(await f.escrow.withdrawable(ETH, f.arbiter)).to.equal(fee);
      expect(await f.escrow.withdrawable(ETH, f.receiver)).to.equal(toReceiver);
      expect(await f.escrow.withdrawable(ETH, f.sender)).to.equal(toSender);
      expect((await f.escrow.getEscrow(id)).status).to.equal(S.Resolved);
    });

    it("100% to receiver and 0% to receiver both work", async function () {
      const f = await loadFixture(deployFixture);
      const a = await disputed(f);
      const b = await disputed(f);
      await f.escrow.connect(f.arbiter).resolve(a, 10_000);
      await f.escrow.connect(f.arbiter).resolve(b, 0);
      const fee = (ONE * FEE_BPS) / 10_000n;
      expect(await f.escrow.withdrawable(ETH, f.receiver)).to.equal(ONE - fee);
      expect(await f.escrow.withdrawable(ETH, f.sender)).to.equal(ONE - fee);
    });

    it("fee is fixed at creation time", async function () {
      const f = await loadFixture(deployFixture);
      const id = await disputed(f);
      await f.escrow.setArbiterFee(1000);
      await f.escrow.connect(f.arbiter).resolve(id, 0);
      expect(await f.escrow.withdrawable(ETH, f.arbiter)).to.equal((ONE * FEE_BPS) / 10_000n);
    });

    it("rejects share > 100%", async function () {
      const f = await loadFixture(deployFixture);
      const id = await disputed(f);
      await expect(f.escrow.connect(f.arbiter).resolve(id, 10_001)).to.be.revertedWithCustomError(f.escrow, "InvalidShare");
    });

    it("parties and outsiders cannot resolve", async function () {
      const f = await loadFixture(deployFixture);
      const id = await disputed(f);
      for (const who of [f.sender, f.receiver, f.outsider]) {
        await expect(f.escrow.connect(who).resolve(id, 5000)).to.be.revertedWithCustomError(f.escrow, "NotAuthorized");
      }
    });

    it("owner can only step in after the arbiter has been silent for 30 days, and takes no fee", async function () {
      const f = await loadFixture(deployFixture);
      const id = await disputed(f);
      await expect(f.escrow.connect(f.owner).resolve(id, 5000)).to.be.revertedWithCustomError(f.escrow, "TooEarly");
      await time.increase(30n * DAY + 1n);
      await expect(f.escrow.connect(f.owner).resolve(id, 5000))
        .to.emit(f.escrow, "Resolved")
        .withArgs(id, f.owner.address, ONE / 2n, ONE / 2n, 0);
      expect(await f.escrow.withdrawable(ETH, f.arbiter)).to.equal(0);
    });

    it("only disputed escrows", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await expect(f.escrow.connect(f.arbiter).resolve(id, 5000)).to.be.revertedWithCustomError(f.escrow, "WrongStatus");
    });

    it("works with zero fee", async function () {
      const f = await loadFixture(deployFixture);
      await f.escrow.setArbiterFee(0);
      const id = await disputed(f);
      await f.escrow.connect(f.arbiter).resolve(id, 10_000);
      expect(await f.escrow.withdrawable(ETH, f.receiver)).to.equal(ONE);
      expect(await f.escrow.withdrawable(ETH, f.arbiter)).to.equal(0);
    });
  });

  describe("withdraw", function () {
    it("pays out ETH", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await f.escrow.connect(f.sender).release(id);
      await expect(f.escrow.connect(f.receiver).withdraw(ETH))
        .to.emit(f.escrow, "Withdrawn")
        .withArgs(ETH, f.receiver.address, ONE);
      expect(await f.escrow.withdrawable(ETH, f.receiver)).to.equal(0);
    });

    it("pays out USDC", async function () {
      const f = await loadFixture(deployFixture);
      const token = await f.usdc.getAddress();
      const id = await create(f, { token, amount: USDC(500) });
      await f.escrow.connect(f.sender).release(id);
      await expect(f.escrow.connect(f.receiver).withdraw(token)).to.changeTokenBalances(
        f.usdc,
        [f.escrow, f.receiver],
        [-USDC(500), USDC(500)]
      );
    });

    it("reverts when nothing is owed", async function () {
      const f = await loadFixture(deployFixture);
      await expect(f.escrow.connect(f.receiver).withdraw(ETH)).to.be.revertedWithCustomError(f.escrow, "NothingToWithdraw");
    });

    it("still works while paused", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await f.escrow.pause();
      await f.escrow.connect(f.sender).release(id);
      await expect(f.escrow.connect(f.receiver).withdraw(ETH)).to.changeEtherBalance(f.receiver, ONE);
    });

    it("a smart-contract wallet receiver can be paid", async function () {
      const f = await loadFixture(deployFixture);
      const wallet = await ethers.deployContract("SmartWalletMock");
      const id = await create(f, { receiver: await wallet.getAddress() });
      await f.escrow.connect(f.sender).release(id);
      const data = f.escrow.interface.encodeFunctionData("withdraw", [ETH]);
      await expect(wallet.exec(f.escrow, 0, data)).to.changeEtherBalance(wallet, ONE);
      expect(await wallet.received()).to.equal(ONE);
    });

    it("a receiver that rejects ETH cannot block settlement or other users", async function () {
      const f = await loadFixture(deployFixture);
      const bad = await ethers.deployContract("RejectingReceiver");
      const id1 = await create(f, { receiver: await bad.getAddress() });
      const id2 = await create(f);
      await f.escrow.connect(f.sender).release(id1); // settlement succeeds
      await f.escrow.connect(f.sender).release(id2);
      const data = f.escrow.interface.encodeFunctionData("withdraw", [ETH]);
      await expect(bad.exec(f.escrow, data)).to.be.revertedWithCustomError(f.escrow, "EthTransferFailed");
      await expect(f.escrow.connect(f.receiver).withdraw(ETH)).to.changeEtherBalance(f.receiver, ONE);
    });

    it("blocks re-entrancy", async function () {
      const f = await loadFixture(deployFixture);
      const attacker = await ethers.deployContract("ReentrantWithdrawer", [await f.escrow.getAddress()]);
      const id = await create(f, { receiver: await attacker.getAddress() });
      await f.escrow.connect(f.sender).release(id);
      const data = f.escrow.interface.encodeFunctionData("withdraw", [ETH]);
      await expect(attacker.exec(f.escrow, 0, data)).to.changeEtherBalance(attacker, ONE);
      expect(await attacker.reentered()).to.equal(true);
      expect(await attacker.reentrySucceeded()).to.equal(false);
    });
  });

  describe("admin", function () {
    it("only owner can change settings", async function () {
      const f = await loadFixture(deployFixture);
      const e = f.escrow.connect(f.outsider);
      for (const call of [
        () => e.setTokenAllowed(f.usdc, false),
        () => e.setDefaultArbiter(f.outsider),
        () => e.setArbiterFee(0),
        () => e.pause(),
        () => e.unpause(),
      ]) {
        await expect(call()).to.be.revertedWithCustomError(f.escrow, "OwnableUnauthorizedAccount");
      }
    });

    it("setters update state and emit", async function () {
      const f = await loadFixture(deployFixture);
      await expect(f.escrow.setTokenAllowed(f.usdc, false)).to.emit(f.escrow, "TokenAllowed").withArgs(await f.usdc.getAddress(), false);
      await expect(f.escrow.setDefaultArbiter(f.arbiter2)).to.emit(f.escrow, "DefaultArbiterSet").withArgs(f.arbiter2.address);
      await expect(f.escrow.setArbiterFee(500)).to.emit(f.escrow, "ArbiterFeeSet").withArgs(500);
      expect(await f.escrow.allowedTokens(f.usdc)).to.equal(false);
      expect(await f.escrow.defaultArbiter()).to.equal(f.arbiter2.address);
      expect(await f.escrow.arbiterFeeBps()).to.equal(500);
    });

    it("deposit caps: per token, exact cap allowed, 0 = unlimited, owner only", async function () {
      const f = await loadFixture(deployFixture);
      await expect(f.escrow.setMaxEscrowAmount(ETH, ONE)).to.emit(f.escrow, "MaxEscrowAmountSet").withArgs(ETH, ONE);
      await expect(create(f, { amount: ONE + 1n })).to.be.revertedWithCustomError(f.escrow, "AmountAboveCap").withArgs(ONE);
      expect(await create(f, { amount: ONE })).to.equal(1n);

      // the ETH cap doesn't affect USDC, and vice versa
      const usdc = await f.usdc.getAddress();
      expect(await create(f, { token: usdc, amount: USDC(5000) })).to.equal(2n);
      await f.escrow.setMaxEscrowAmount(usdc, USDC(1000));
      await expect(create(f, { token: usdc, amount: USDC(1000) + 1n })).to.be.revertedWithCustomError(f.escrow, "AmountAboveCap");

      await f.escrow.setMaxEscrowAmount(ETH, 0);
      expect(await create(f, { amount: ONE * 50n })).to.equal(3n);

      await expect(f.escrow.connect(f.outsider).setMaxEscrowAmount(ETH, 1)).to.be.revertedWithCustomError(
        f.escrow,
        "OwnableUnauthorizedAccount"
      );
    });

    it("lowering a cap never affects existing escrows", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f, { amount: ONE * 5n });
      await f.escrow.setMaxEscrowAmount(ETH, ONE);
      await f.escrow.connect(f.sender).release(id);
      await expect(f.escrow.connect(f.receiver).withdraw(ETH)).to.changeEtherBalance(f.receiver, ONE * 5n);
    });

    it("rejects invalid settings", async function () {
      const f = await loadFixture(deployFixture);
      await expect(f.escrow.setTokenAllowed(ETH, true)).to.be.revertedWithCustomError(f.escrow, "ZeroAddress");
      await expect(f.escrow.setArbiterFee(1001)).to.be.revertedWithCustomError(f.escrow, "InvalidFee");
    });

    it("unpause re-enables creation", async function () {
      const f = await loadFixture(deployFixture);
      await f.escrow.pause();
      await f.escrow.unpause();
      expect(await create(f)).to.equal(1n);
    });

    it("ownership transfer is two-step", async function () {
      const f = await loadFixture(deployFixture);
      await f.escrow.transferOwnership(f.outsider);
      expect(await f.escrow.owner()).to.equal(f.owner.address);
      await f.escrow.connect(f.outsider).acceptOwnership();
      expect(await f.escrow.owner()).to.equal(f.outsider.address);
    });
  });

  // Each of the 7 faults confirmed in the old DigitalLocker, now proven fixed.
  describe("audit regressions (old DigitalLocker faults)", function () {
    it("A1: receiver is protected — sender can't wait out the deadline after delivery", async function () {
      const f = await loadFixture(deployFixture);
      const id = await create(f);
      await f.escrow.connect(f.receiver).markDelivered(id);
      await time.increase(30n * DAY);
      await expect(f.escrow.connect(f.sender).refund(id)).to.be.revertedWithCustomError(f.escrow, "WrongStatus");
      await f.escrow.connect(f.receiver).claim(id);
      expect(await f.escrow.withdrawable(ETH, f.receiver)).to.equal(ONE);
    });

    // A2 (smart-wallet receivers) and A7 (stablecoins) are covered in the withdraw / createEscrow tests.

    it("A3: address(0) receiver rejected", async function () {
      const f = await loadFixture(deployFixture);
      await expect(create(f, { receiver: ETH })).to.be.revertedWithCustomError(f.escrow, "ZeroAddress");
    });

    it("A4: zero duration rejected", async function () {
      const f = await loadFixture(deployFixture);
      await expect(create(f, { delivery: 0n })).to.be.revertedWithCustomError(f.escrow, "InvalidDuration");
    });

    it("A5: actions on non-existent escrows revert instead of emitting fake events", async function () {
      const f = await loadFixture(deployFixture);
      for (const fn of ["refund", "release", "claim", "dispute", "cancelByReceiver", "markDelivered"]) {
        await expect(f.escrow.connect(f.sender)[fn](999)).to.be.revertedWithCustomError(f.escrow, "EscrowNotFound");
      }
      await expect(f.escrow.connect(f.arbiter).resolve(999, 0)).to.be.revertedWithCustomError(f.escrow, "EscrowNotFound");
    });

    it("A6: huge duration gives a clear error, self-escrow rejected", async function () {
      const f = await loadFixture(deployFixture);
      await expect(create(f, { delivery: 2n ** 64n - 1n })).to.be.revertedWithCustomError(f.escrow, "InvalidDuration");
      await expect(create(f, { receiver: f.sender.address })).to.be.revertedWithCustomError(f.escrow, "InvalidParties");
    });
  });
});
