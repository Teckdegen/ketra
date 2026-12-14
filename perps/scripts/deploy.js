// npx hardhat run scripts/deploy.js --network base   (needs PRIVATE_KEY; OWNER optional, defaults to the deployer)
// Then run scripts/quotes.js to price every other Clanker quote token.
const { ethers, network } = require("hardhat");
const fs = require("fs");
const path = require("path");
const { BASE, CHAINLINK_QUOTES } = require("./addresses");

async function main() {
  const [deployer] = await ethers.getSigners();
  const owner = process.env.OWNER || deployer.address;
  // The deployer owns the oracle while the quote sources are set, then hands it to OWNER (who must acceptOwnership).
  const oracle = await (await ethers.getContractFactory("ClankerOracle")).deploy(
    BASE.clankerFactory,
    BASE.clankerHook,
    BASE.stateView,
    BASE.sequencerUptime,
    deployer.address,
  );
  await oracle.waitForDeployment();
  for (const [quote, feed, maxAge] of CHAINLINK_QUOTES) await (await oracle.setChainlinkSource(quote, feed, maxAge)).wait();
  const perps = await (await ethers.getContractFactory("DradePerps")).deploy(BASE.usdc, oracle.target, owner);
  await perps.waitForDeployment();

  const block = await ethers.provider.getBlockNumber();
  const out = { network: network.name, chainId: BASE.chainId, owner, oracle: oracle.target, perps: perps.target, block, at: new Date().toISOString() };
  fs.mkdirSync(path.join(__dirname, "..", "deployments"), { recursive: true });
  fs.writeFileSync(path.join(__dirname, "..", "deployments", `${network.name}.json`), JSON.stringify(out, null, 2));
  console.log(out);
  console.log("Next: ORACLE=" + oracle.target + " node scripts/quotes.js, then transfer the oracle to " + owner);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
