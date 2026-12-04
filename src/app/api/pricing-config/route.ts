// Task 158b — public pricing config for the Plans page: the yearly-billing
// discount (free months) is admin-configurable, so the displayed yearly
// prices must be computed from the live value, not baked into the client.
import { NextResponse } from "next/server";
import { getAnnualFreeMonths } from "@/lib/latent/pricing-config";

export const dynamic = "force-dynamic";

export async function GET() {
  const annualFreeMonths = await getAnnualFreeMonths();
  return NextResponse.json({ annualFreeMonths });
}
