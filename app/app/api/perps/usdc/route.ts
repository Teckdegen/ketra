/**
 * A wallet's USDC balance on Base, read with a plain eth_call. Read only: the trading account starts at this
 * balance, but nothing is ever moved from the wallet.
 */
const RPC = process.env.BASE_RPC || "https://mainnet.base.org";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

export async function GET(request: Request) {
  const address = (new URL(request.url).searchParams.get("address") ?? "").toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(address)) return Response.json({ error: "Unknown address." }, { status: 400 });
  try {
    const response = await fetch(RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "eth_call",
        // balanceOf(address)
        params: [{ to: USDC, data: `0x70a08231${address.slice(2).padStart(64, "0")}` }, "latest"],
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await response.json()) as { result?: string; error?: unknown };
    if (!response.ok || !body.result) throw new Error("no result");
    // USDC has 6 decimals.
    return Response.json({ usdc: Number(BigInt(body.result)) / 1e6 });
  } catch {
    return Response.json({ error: "Could not read your USDC on Base." }, { status: 502 });
  }
}
