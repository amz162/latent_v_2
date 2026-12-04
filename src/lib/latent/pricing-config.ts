// Task 158b — admin-configurable pricing knobs, stored in the existing
// PlatformSetting KV table (same store as /api/admin/settings). Currently
// one knob: the yearly-billing discount, expressed as free months out of
// 12 — yearly price = monthly price × (12 − freeMonths). Fail-safe: any
// missing/malformed value falls back to the default, never throws.
import { db } from "@/lib/db";

export const ANNUAL_FREE_MONTHS_KEY = "pricing.annual_free_months";
export const DEFAULT_ANNUAL_FREE_MONTHS = 2;
export const MAX_ANNUAL_FREE_MONTHS = 6;

export function isValidAnnualFreeMonths(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_ANNUAL_FREE_MONTHS;
}

export async function getAnnualFreeMonths(): Promise<number> {
  try {
    const row = await db.platformSetting.findUnique({ where: { key: ANNUAL_FREE_MONTHS_KEY } });
    if (row) {
      const v: unknown = JSON.parse(row.valueJson);
      if (isValidAnnualFreeMonths(v)) return v;
    }
  } catch {
    // DB/parse failure → default (fail-safe, same policy as getPlatformSettings)
  }
  return DEFAULT_ANNUAL_FREE_MONTHS;
}

export async function setAnnualFreeMonths(months: number, updatedBy: string): Promise<void> {
  const valueJson = JSON.stringify(months);
  await db.platformSetting.upsert({
    where: { key: ANNUAL_FREE_MONTHS_KEY },
    create: {
      key: ANNUAL_FREE_MONTHS_KEY,
      valueJson,
      description: "Yearly billing discount: free months out of 12 (yearly price = monthly × (12 − free months)).",
      updatedBy,
    },
    update: { valueJson, updatedBy },
  });
}
