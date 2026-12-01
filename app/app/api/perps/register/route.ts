import { allow } from "@/lib/limit";
import { PerpsError, register } from "@/lib/perps/engine";

export async function POST(request: Request) {
  if (!allow("perps-register", request, 20, 60 * 1000)) return Response.json({ error: "Too many requests. Wait a moment." }, { status: 429 });
  const body = await request.json().catch(() => null);
  try {
    return Response.json(await register(body));
  } catch (error) {
    const status = error instanceof PerpsError ? error.status : 500;
    return Response.json({ error: error instanceof PerpsError ? error.message : "Could not register." }, { status });
  }
}
