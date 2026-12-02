import { NextResponse } from "next/server";
import { guardUser } from "@/lib/latent/access-control";
import { proxyCached } from "@/lib/latent/proxy-cache";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ symbol: string }> }
) {
  const __g = await guardUser(_req, "feature.market_data");
  if (__g) return __g;
  const { symbol } = await params;
  try {
    const { data, cached } = await proxyCached("financials", symbol, 21600, async () => {
      const res = await fetch(`https://api.askanalyst.com.pk/api/financialstatement/${encodeURIComponent(symbol)}`, {
        headers: { "Accept": "application/json" },
        cache: "no-store",
      });
      if (!res.ok) return null;
      return res.json();
    });
    if (!data) return NextResponse.json({ error: "Upstream error" }, { status: 502 });
    return NextResponse.json({ financials: data, cached });
  } catch (err) {
    console.error(`[/api/psx/financials/${symbol}] error:`, err);
    return NextResponse.json({ error: "Failed to fetch financial statement" }, { status: 502 });
  }
}
