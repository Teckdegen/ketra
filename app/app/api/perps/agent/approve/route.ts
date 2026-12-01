import { allow } from "@/lib/limit";
import { approveAgent, PerpsError } from "@/lib/perps/engine";

/** The trader's own wallet signed Hyperliquid's ApproveAgent; check it and submit it to Hyperliquid. */
export async function POST(request: Request) {
  if (!allow("perps-approve", request, 20, 60 * 1000)) return Response.json({ error: "Too many requests. Wait a moment." }, { status: 429 });
  const body = (await request.json().catch(() => null)) as { trader?: string; chainId?: number; signature?: string } | null;
  if (!body?.trader || !body.signature) return Response.json({ error: "Send the wallet signature." }, { status: 400 });
  try {
    return Response.json(await approveAgent({ trader: body.trader, chainId: Number(body.chainId), signature: body.signature }));
  } catch (error) {
    const status = error instanceof PerpsError ? error.status : 500;
    return Response.json({ error: error instanceof PerpsError ? error.message : "Could not enable trading." }, { status });
  }
}
