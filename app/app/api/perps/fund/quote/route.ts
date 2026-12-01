import { allow } from "@/lib/limit";
import { linkedWallet } from "@/lib/perps/engine";
import { fundQuote } from "@/lib/perps/relay";

/** A Relay quote for exactly `usdc` landing in the trader's own Hyperliquid account. */
export async function POST(request: Request) {
  if (!allow("perps-fund", request, 40, 60 * 1000)) return Response.json({ error: "Too many requests. Wait a moment." }, { status: 429 });
  const body = (await request.json().catch(() => null)) as { trader?: string; chainId?: number; token?: string; usdc?: number } | null;
  const owner = body?.trader ? linkedWallet(body.trader) : null;
  if (!owner) return Response.json({ error: "Connect your wallet first." }, { status: 400 });
  const usdc = Number(body?.usdc);
  if (!Number.isFinite(usdc) || usdc < 5 || usdc > 1_000_000) return Response.json({ error: "Bridge between $5 and $1,000,000." }, { status: 400 });
  if (!/^0x[0-9a-fA-F]{40}$/.test(String(body?.token))) return Response.json({ error: "Pick a token." }, { status: 400 });
  try {
    return Response.json(await fundQuote({ owner, chainId: Number(body?.chainId), token: String(body?.token), usdc }));
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Relay has no route for this right now." }, { status: 502 });
  }
}
