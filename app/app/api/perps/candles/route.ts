import { candles, TIMEFRAMES, type Timeframe } from "@/lib/perps/hyperliquid";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const name = params.get("market") ?? "";
  const timeframe = (params.get("timeframe") ?? "1h") as Timeframe;
  if (!/^[A-Za-z0-9]{1,20}-USD$/.test(name) || !TIMEFRAMES.includes(timeframe)) {
    return Response.json({ error: "Unknown market or timeframe." }, { status: 400 });
  }
  try {
    return Response.json({ candles: await candles(name, timeframe) });
  } catch {
    return Response.json({ error: "Hyperliquid did not answer." }, { status: 502 });
  }
}
