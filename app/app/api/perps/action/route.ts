import { allow } from "@/lib/limit";
import { act, PerpsError } from "@/lib/perps/engine";

/** Every trade, cancel, close and faucet request arrives here as an ML-DSA-44 signed envelope. */
export async function POST(request: Request) {
  if (!allow("perps-action", request, 120, 60 * 1000)) return Response.json({ error: "Too many requests. Wait a moment." }, { status: 429 });
  const body = await request.json().catch(() => null);
  if (!body?.envelope || typeof body.signature !== "string") return Response.json({ error: "Send a signed envelope." }, { status: 400 });
  try {
    return Response.json({ ok: true, ...(await act(body)) });
  } catch (error) {
    const status = error instanceof PerpsError ? error.status : 500;
    return Response.json({ error: error instanceof PerpsError ? error.message : "Could not run that." }, { status });
  }
}
