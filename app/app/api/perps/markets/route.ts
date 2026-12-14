import { clankerMarkets } from "@/lib/perps/clanker";

export async function GET() {
  try {
    return Response.json({ markets: await clankerMarkets() });
  } catch {
    return Response.json({ error: "Clanker did not answer." }, { status: 502 });
  }
}
