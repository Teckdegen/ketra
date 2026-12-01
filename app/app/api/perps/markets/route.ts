import { markets } from "@/lib/perps/hyperliquid";

export async function GET() {
  try {
    return Response.json({ markets: await markets() });
  } catch {
    return Response.json({ error: "Hyperliquid did not answer." }, { status: 502 });
  }
}
