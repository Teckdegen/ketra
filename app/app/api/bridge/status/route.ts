import { relayStatus } from "@/lib/relay-link";

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^0x[0-9a-fA-F]{64}$/.test(id)) return Response.json({ error: "Unknown request." }, { status: 400 });
  try {
    return Response.json(await relayStatus(id));
  } catch {
    return Response.json({ status: "unknown", inTxHashes: [], outTxHashes: [] });
  }
}
