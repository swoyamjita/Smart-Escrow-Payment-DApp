const { ethers } = require("hardhat");

async function main() {
  const Locker = await ethers.getContractFactory("DigitalLocker");
  const locker = await Locker.deploy();

  await locker.waitForDeployment();

  console.log("DigitalLocker deployed at:", await locker.getAddress());
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
