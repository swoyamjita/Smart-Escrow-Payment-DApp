// Deploys SmartEscrow + CampusToken and writes addresses, ABIs and the deploy block to
// deployments/<network>.json for the backend (indexer) and frontend.
//
//   npx hardhat run scripts/deploy.js --network localhost
//   npx hardhat run scripts/deploy.js --network baseSepolia
//   CONFIRM_MAINNET=yes AUDITED=yes ... npx hardhat run scripts/deploy.js --network base
//
// Env:
//   ESCROW_OWNER          owner/admin (a multisig such as Safe on real networks). Default: deployer
//   DEFAULT_ARBITER       default dispute arbiter (required off local chains)
//   ARBITER_FEE_BPS       arbiter fee, basis points, max 1000. Default 200 (2%)
//   USDC_ADDRESS          defaults to Circle's USDC on Base / Base Sepolia; MockUSDC on local chains
//   MAX_ETH_PER_ESCROW    per-escrow cap in ETH (e.g. "0.5"). Required on mainnet
//   MAX_USDC_PER_ESCROW   per-escrow cap in USDC (e.g. "1000"). Required on mainnet
//   VERIFY=true           verify source on Basescan/Sourcify after deploying
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { buildDeployConfig } = require("./lib/deployConfig");

const { ethers, network, artifacts } = hre;

async function main() {
  const signers = await ethers.getSigners();
  if (!signers.length) throw new Error(`No deployer account for ${network.name}. Run: npx hardhat vars set DEPLOYER_PRIVATE_KEY`);
  const deployer = signers[0];
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  const cfg = buildDeployConfig(chainId, deployer.address, process.env, signers.map((s) => s.address));

  const balance = await ethers.provider.getBalance(deployer);
  console.log(`Network ${network.name} (chainId ${chainId}), deployer ${deployer.address}, balance ${ethers.formatEther(balance)} ETH`);

  const escrow = await ethers.deployContract("SmartEscrow", [deployer.address, cfg.arbiter, cfg.feeBps]);
  const deployTx = escrow.deploymentTransaction();
  await escrow.waitForDeployment();
  const deployBlock = (await deployTx.wait()).blockNumber;
  const escrowAddress = await escrow.getAddress();
  console.log("SmartEscrow deployed at:", escrowAddress, `(block ${deployBlock})`);

  const token = await ethers.deployContract("CampusToken", [cfg.owner]);
  await token.waitForDeployment();
  const tokenAddress = await token.getAddress();
  console.log("CampusToken deployed at:", tokenAddress);

  let usdc = cfg.usdc;
  if (cfg.deployMockUsdc) {
    const mock = await ethers.deployContract("MockERC20", ["Mock USDC", "USDC", 6]);
    await mock.waitForDeployment();
    usdc = await mock.getAddress();
    console.log("MockUSDC deployed at:", usdc);
  }

  // Configure while the deployer is still the owner.
  if (usdc) {
    await (await escrow.setTokenAllowed(usdc, true)).wait();
    console.log("Allow-listed USDC:", usdc);
  }
  if (cfg.maxEth) {
    await (await escrow.setMaxEscrowAmount(ethers.ZeroAddress, cfg.maxEth)).wait();
    console.log(`Cap: ${ethers.formatEther(cfg.maxEth)} ETH per escrow`);
  }
  if (cfg.maxUsdc && usdc) {
    await (await escrow.setMaxEscrowAmount(usdc, cfg.maxUsdc)).wait();
    console.log(`Cap: ${ethers.formatUnits(cfg.maxUsdc, 6)} USDC per escrow`);
  }

  // Hand ownership to the intended owner last (two-step: they must call acceptOwnership()).
  if (cfg.owner.toLowerCase() !== deployer.address.toLowerCase()) {
    await (await escrow.transferOwnership(cfg.owner)).wait();
    console.log(`Ownership transfer started -> ${cfg.owner}. The owner must call acceptOwnership() to finish.`);
  }

  const out = {
    network: network.name,
    chainId,
    deployedAt: new Date().toISOString(),
    deployBlock,
    contracts: {
      SmartEscrow: { address: escrowAddress, abi: (await artifacts.readArtifact("SmartEscrow")).abi },
      CampusToken: { address: tokenAddress, abi: (await artifacts.readArtifact("CampusToken")).abi },
    },
    usdc: usdc || null,
    settings: {
      owner: cfg.owner,
      defaultArbiter: cfg.arbiter,
      arbiterFeeBps: cfg.feeBps,
      maxEthPerEscrow: cfg.maxEth.toString(),
      maxUsdcPerEscrow: cfg.maxUsdc.toString(),
    },
  };
  const dir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${network.name}.json`);
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  console.log("Wrote", path.relative(process.cwd(), file), `— set the backend's INDEXER_START_BLOCK=${deployBlock}`);

  if (!cfg.isDev) {
    const verifyArgs = [
      ["SmartEscrow", escrowAddress, [deployer.address, cfg.arbiter, cfg.feeBps]],
      ["CampusToken", tokenAddress, [cfg.owner]],
    ];
    if (process.env.VERIFY === "true") {
      console.log("Waiting for a few confirmations before verifying…");
      await deployTx.wait(5);
      for (const [name, address, constructorArguments] of verifyArgs) {
        try {
          await hre.run("verify:verify", { address, constructorArguments });
        } catch (e) {
          console.warn(`Verification of ${name} failed: ${e.message}`);
        }
      }
    } else {
      console.log("Verify with:");
      for (const [, address, args] of verifyArgs) console.log(`  npx hardhat verify --network ${network.name} ${address} ${args.join(" ")}`);
    }
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
