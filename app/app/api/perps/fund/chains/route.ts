import { fundChains } from "@/lib/perps/relay";

export async function GET() {
  try {
    return Response.json({ chains: await fundChains() });
  } catch {
    return Response.json({ error: "Relay did not answer." }, { status: 502 });
  }
}
