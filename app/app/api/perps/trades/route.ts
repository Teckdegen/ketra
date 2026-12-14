import { ADDRESS, clankerTrades } from "@/lib/perps/clanker";

export async function GET(request: Request) {
  const address = (new URL(request.url).searchParams.get("market") ?? "").toLowerCase();
  if (!ADDRESS.test(address)) return Response.json({ error: "Unknown market." }, { status: 400 });
  try {
    return Response.json({ trades: await clankerTrades(address) });
  } catch {
    return Response.json({ error: "Clanker did not answer." }, { status: 502 });
  }
}
