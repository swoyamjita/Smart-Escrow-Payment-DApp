const { expect } = require("chai");
const { buildDeployConfig, KNOWN_USDC } = require("../scripts/lib/deployConfig");

const DEPLOYER = "0x1111111111111111111111111111111111111111";
const SAFE = "0x2222222222222222222222222222222222222222";
const ARB = "0x3333333333333333333333333333333333333333";
const GOOD_MAINNET = {
  ESCROW_OWNER: SAFE,
  DEFAULT_ARBITER: ARB,
  MAX_ETH_PER_ESCROW: "0.5",
  MAX_USDC_PER_ESCROW: "1000",
  CONFIRM_MAINNET: "yes",
  AUDITED: "yes",
};

describe("deploy config safety rules", function () {
  it("local chain: defaults to the deployer as owner, second signer as arbiter, mock USDC", function () {
    const c = buildDeployConfig(31337, DEPLOYER, {}, [DEPLOYER, ARB]);
    expect(c.owner).to.equal(DEPLOYER);
    expect(c.arbiter).to.equal(ARB);
    expect(c.deployMockUsdc).to.equal(true);
    expect(c.maxEth).to.equal(0n);
  });

  it("testnet: requires an arbiter and uses Circle's USDC", function () {
    expect(() => buildDeployConfig(84532, DEPLOYER, {})).to.throw(/DEFAULT_ARBITER/);
    const c = buildDeployConfig(84532, DEPLOYER, { DEFAULT_ARBITER: ARB, MAX_ETH_PER_ESCROW: "0.1" });
    expect(c.usdc).to.equal(KNOWN_USDC[84532]);
    expect(c.deployMockUsdc).to.equal(false);
    expect(c.maxEth).to.equal(100000000000000000n);
  });

  it("mainnet: accepts a fully guarded config", function () {
    const c = buildDeployConfig(8453, DEPLOYER, GOOD_MAINNET);
    expect(c.owner).to.equal(SAFE);
    expect(c.maxUsdc).to.equal(1_000_000_000n);
  });

  for (const [what, override, msg] of [
    ["no confirmation", { CONFIRM_MAINNET: undefined }, /CONFIRM_MAINNET/],
    ["deployer as owner", { ESCROW_OWNER: undefined }, /multisig/],
    ["deployer as arbiter", { DEFAULT_ARBITER: DEPLOYER }, /DEFAULT_ARBITER must not be the deployer/],
    ["no ETH cap", { MAX_ETH_PER_ESCROW: undefined }, /MAX_ETH_PER_ESCROW/],
    ["no USDC cap", { MAX_USDC_PER_ESCROW: undefined }, /MAX_USDC_PER_ESCROW/],
    ["not audited", { AUDITED: undefined }, /audit/],
  ]) {
    it(`mainnet: refuses ${what}`, function () {
      expect(() => buildDeployConfig(8453, DEPLOYER, { ...GOOD_MAINNET, ...override })).to.throw(msg);
    });
  }

  it("rejects bad addresses and fees anywhere", function () {
    expect(() => buildDeployConfig(84532, DEPLOYER, { DEFAULT_ARBITER: "0x123" })).to.throw(/not a valid address/);
    expect(() => buildDeployConfig(31337, DEPLOYER, { ARBITER_FEE_BPS: "1001" }, [DEPLOYER, ARB])).to.throw(/ARBITER_FEE_BPS/);
  });
});
