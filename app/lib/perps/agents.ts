import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Wallet } from "ethers";

/**
 * Agent keys: one per trader, approved once by the trader's own wallet on Hyperliquid. An agent can place and cancel
 * orders and change leverage, but Hyperliquid never lets it withdraw or transfer funds. Ketra only uses it after the
 * trader's ML-DSA-44 signature for that exact request has been verified.
 *
 * Keys are stored encrypted (AES-256-GCM). The key-encryption secret is KETRA_AGENT_SECRET; in development, without
 * it, a random secret is created once in .data/agent-secret (owner-only permissions).
 */
const SECRET_FILE = path.join(process.cwd(), ".data", "agent-secret");

function secret() {
  const fromEnv = process.env.KETRA_AGENT_SECRET;
  if (fromEnv) return createHash("sha256").update(fromEnv).digest();
  if (process.env.NODE_ENV === "production" && process.env.KETRA_ALLOW_FILE_SECRET !== "1") {
    throw new Error("KETRA_AGENT_SECRET is not set on the server.");
  }
  if (!existsSync(SECRET_FILE)) {
    mkdirSync(path.dirname(SECRET_FILE), { recursive: true });
    writeFileSync(SECRET_FILE, randomBytes(32).toString("hex"), { mode: 0o600 });
  }
  chmodSync(SECRET_FILE, 0o600);
  return createHash("sha256").update(readFileSync(SECRET_FILE, "utf8").trim()).digest();
}

export type SealedAgent = { address: string; sealed: string; name: string; approved: boolean; approvalNonce?: number };

export function newAgent(name: string): SealedAgent {
  const wallet = Wallet.createRandom();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret(), iv);
  const body = Buffer.concat([cipher.update(wallet.privateKey.slice(2), "hex"), cipher.final()]);
  const sealed = [iv, cipher.getAuthTag(), body].map((part) => part.toString("hex")).join(".");
  return { address: wallet.address, sealed, name, approved: false };
}

export function openAgent(agent: SealedAgent) {
  const [iv, tag, body] = agent.sealed.split(".").map((part) => Buffer.from(part, "hex"));
  const decipher = createDecipheriv("aes-256-gcm", secret(), iv);
  decipher.setAuthTag(tag);
  const key = Buffer.concat([decipher.update(body), decipher.final()]).toString("hex");
  const wallet = new Wallet(`0x${key}`);
  if (wallet.address !== agent.address) throw new Error("The stored agent key does not match its address.");
  return wallet;
}
