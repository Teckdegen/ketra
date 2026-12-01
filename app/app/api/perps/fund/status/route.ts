import { fundStatus } from "@/lib/perps/relay";

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^0x[0-9a-fA-F]{64}$/.test(id)) return Response.json({ error: "Unknown request." }, { status: 400 });
  try {
    return Response.json(await fundStatus(id));
  } catch {
    return Response.json({ status: "unknown" });
  }
}
