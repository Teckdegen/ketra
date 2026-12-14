require("dotenv").config();
require("@nomicfoundation/hardhat-toolbox");

const BASE_RPC = process.env.BASE_RPC || "https://base-rpc.publicnode.com";

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.30",
    settings: { optimizer: { enabled: true, runs: 1000 }, viaIR: true, evmVersion: "cancun" },
  },
  networks: {
    hardhat: process.env.FORK_BASE ? { chainId: 8453, forking: { url: BASE_RPC } } : {},
    base: { url: BASE_RPC, chainId: 8453, accounts: process.env.PRIVATE_KEY ? [process.env.PRIVATE_KEY] : [] },
  },
};
