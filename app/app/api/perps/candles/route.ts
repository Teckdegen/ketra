import { ADDRESS, CLANKER_TIMEFRAMES, clankerCandles } from "@/lib/perps/clanker";
import type { Timeframe } from "@/lib/perps/types";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const address = (params.get("market") ?? "").toLowerCase();
  const timeframe = (params.get("timeframe") ?? "1h") as Timeframe;
  if (!ADDRESS.test(address) || !CLANKER_TIMEFRAMES.includes(timeframe)) {
    return Response.json({ error: "Unknown market or timeframe." }, { status: 400 });
  }
  try {
    return Response.json({ candles: await clankerCandles(address, timeframe) });
  } catch {
    return Response.json({ error: "Clanker did not answer." }, { status: 502 });
  }
}
