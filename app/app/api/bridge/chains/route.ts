import { relayChains } from "@/lib/relay-link";

export async function GET() {
  try {
    return Response.json({ chains: await relayChains() });
  } catch {
    return Response.json({ error: "Relay did not answer. Try again." }, { status: 502 });
  }
}
