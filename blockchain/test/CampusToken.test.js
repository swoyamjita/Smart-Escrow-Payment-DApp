const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("CampusToken", function () {
  async function deploy() {
    const [admin, minter, student, outsider] = await ethers.getSigners();
    const token = await ethers.deployContract("CampusToken", [admin.address]);
    await token.grantRole(await token.MINTER_ROLE(), minter);
    return { token, admin, minter, student, outsider };
  }

  it("has no premint", async function () {
    const { token } = await deploy();
    expect(await token.totalSupply()).to.equal(0);
  });

  it("minter can mint", async function () {
    const { token, minter, student } = await deploy();
    await token.connect(minter).mint(student, 100n);
    expect(await token.balanceOf(student)).to.equal(100n);
  });

  it("admin without MINTER_ROLE and outsiders cannot mint", async function () {
    const { token, admin, outsider, student } = await deploy();
    for (const who of [admin, outsider]) {
      await expect(token.connect(who).mint(student, 1n)).to.be.revertedWithCustomError(token, "AccessControlUnauthorizedAccount");
    }
  });

  it("rejects zero addresses", async function () {
    const { token, minter } = await deploy();
    await expect(token.connect(minter).mint(ethers.ZeroAddress, 1n)).to.be.revertedWithCustomError(token, "ZeroAddress");
    const F = await ethers.getContractFactory("CampusToken");
    await expect(F.deploy(ethers.ZeroAddress)).to.be.revertedWithCustomError(F, "ZeroAddress");
  });

  it("admin can revoke minters", async function () {
    const { token, minter, student } = await deploy();
    await token.revokeRole(await token.MINTER_ROLE(), minter);
    await expect(token.connect(minter).mint(student, 1n)).to.be.reverted;
  });
});
