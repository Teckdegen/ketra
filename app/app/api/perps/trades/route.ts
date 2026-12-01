import { trades } from "@/lib/perps/hyperliquid";

export async function GET(request: Request) {
  const name = new URL(request.url).searchParams.get("market") ?? "";
  if (!/^[A-Za-z0-9]{1,20}-USD$/.test(name)) return Response.json({ error: "Unknown market." }, { status: 400 });
  try {
    return Response.json({ trades: await trades(name) });
  } catch {
    return Response.json({ error: "Hyperliquid did not answer." }, { status: 502 });
  }
}
