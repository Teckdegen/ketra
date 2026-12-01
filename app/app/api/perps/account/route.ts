import { account, PerpsError } from "@/lib/perps/engine";

export async function GET(request: Request) {
  const trader = new URL(request.url).searchParams.get("trader") ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(trader)) return Response.json({ error: "Unknown trader." }, { status: 400 });
  try {
    return Response.json(await account(trader));
  } catch (error) {
    const status = error instanceof PerpsError ? error.status : 502;
    return Response.json({ error: error instanceof PerpsError ? error.message : "Could not load the account." }, { status });
  }
}
