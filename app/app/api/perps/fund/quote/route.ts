import { allow } from "@/lib/limit";
import { linkedWallet } from "@/lib/perps/engine";
import { fundQuote } from "@/lib/perps/relay";

/** A Relay quote for exactly `usdc` landing in the trader's own Hyperliquid account, paid in HYPE on HyperEVM. */
export async function POST(request: Request) {
  if (!allow("perps-fund", request, 40, 60 * 1000)) return Response.json({ error: "Too many requests. Wait a moment." }, { status: 429 });
  const body = (await request.json().catch(() => null)) as { trader?: string; usdc?: number } | null;
  const owner = body?.trader ? linkedWallet(body.trader) : null;
  if (!owner) return Response.json({ error: "Connect your wallet first." }, { status: 400 });
  const usdc = Number(body?.usdc);
  if (!Number.isFinite(usdc) || usdc < 5 || usdc > 1_000_000) return Response.json({ error: "Fund between $5 and $1,000,000." }, { status: 400 });
  try {
    return Response.json(await fundQuote({ owner, usdc }));
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Relay has no route for this right now." }, { status: 502 });
  }
}
