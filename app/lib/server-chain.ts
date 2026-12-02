import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { Contract, JsonRpcProvider, Wallet, getAddress } from "ethers";
import { CHAIN_ID, RPC, network } from "@/lib/network";

export { CHAIN_ID, RPC };

type Deployment = {
  chainId?: number;
  factory?: string;
  block?: number;
};

function deployment(): Deployment | null {
  const file = path.join(process.cwd(), "vendor", "protocol", "deployments", "elysium.json");
  if (!existsSync(file)) return null;
  const raw = JSON.parse(readFileSync(file, "utf8")) as Deployment;
  return raw.chainId === CHAIN_ID && raw.factory ? raw : null;
}

export function factoryAddress() {
  if (process.env.KETRA_FACTORY) return getAddress(process.env.KETRA_FACTORY);
  const deployed = deployment();
  if (!deployed?.factory) throw new Error(`Drade is not deployed on ${network.name} yet.`);
  return getAddress(deployed.factory);
}

export function factoryBlock() {
  if (process.env.KETRA_FACTORY) return Number(process.env.KETRA_FACTORY_BLOCK || 0);
  return Number(deployment()?.block || 0);
}

function envValue(name: string) {
  if (process.env[name]) return process.env[name]!.trim();
  const file = path.join(process.cwd(), "..", "protocol", ".env");
  if (!existsSync(file)) return "";
  const line = readFileSync(file, "utf8")
    .split(/\r?\n/)
    .find((row) => row.startsWith(`${name}=`));
  return line ? line.slice(name.length + 1).trim().replace(/^['"]|['"]$/g, "") : "";
}

export function gasKey() {
  let value = envValue("PRIVATE_KEY");
  if (/^[0-9a-fA-F]{64}$/.test(value)) value = `0x${value}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(value)) throw new Error("The gas payer is not configured.");
  return value;
}

export function provider() {
  return new JsonRpcProvider(RPC, CHAIN_ID, { staticNetwork: true });
}

export function gasWallet() {
  return new Wallet(gasKey(), provider());
}

export function factoryContract(signer = gasWallet()) {
  return new Contract(
    factoryAddress(),
    [
      "function predictKey(bytes32 salt, bytes runtime) view returns (address)",
      "function predictAccount(bytes32 salt, address pkBlob) view returns (address)",
      "function deployKey(bytes32 salt, bytes runtime) returns (address)",
      "function createAccount(bytes32 salt, address pkBlob) returns (address)",
    ],
    signer,
  );
}

export function deployed(code: string) {
  return typeof code === "string" && code !== "0x";
}

export function safeError(error: unknown, fallback: string) {
  const err = error as { shortMessage?: string; reason?: string; message?: string };
  const text = String(err?.shortMessage || err?.reason || err?.message || fallback);
  if (/gas payer is not configured|PRIVATE_KEY/i.test(text)) return "The gas payer is not configured on the server.";
  if (/not deployed on/i.test(text)) return text.slice(0, 180);
  if (/insufficient funds|needs more (ETH|HYPE)/i.test(text)) return text.slice(0, 180);
  if (/Cannot find module|MODULE_NOT_FOUND|internal\/modules\/cjs\/loader/i.test(text)) {
    return "The wallet server is missing a dependency. Redeploy the app.";
  }
  if (/string did not match the expected pattern/i.test(text)) {
    return `The wallet server could not talk to ${network.name}. Check the RPC and try again.`;
  }
  return text.replace(/0x[0-9a-fA-F]{64}/g, "0x").slice(0, 180);
}
