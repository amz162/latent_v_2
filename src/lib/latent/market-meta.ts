// Task 134 — market metadata produced nightly by the Task 133 feed daemon
// (scripts/task133_feed.py `meta`, from the DPS screener + symbols list):
//   data/companies.json            — every listed symbol + name + sector
//   data/company_fundamentals.json — per symbol: sector, price, P/E,
//                                    market cap, shares (= mcap / price),
//                                    dividend yield
//   data/sector_multiples.json     — per sector: median P/E of members
// These files replace the dead psxdata-api upstreams and the broken
// AskAnalyst generatevaluation2 endpoint behind several routes.
import { promises as fs } from "fs";
import path from "path";

export interface CompanyFundamental {
  name: string;
  sector: string;
  price: number | null;
  pe: number | null;
  marketCap: number | null;
  shares: number | null;
  dividendYield: number | null;
}

export interface CompanyEntry {
  value: string;
  label: string;
  sector?: string;
}

interface Meta {
  at: number;
  companies: CompanyEntry[];
  fundamentals: Record<string, CompanyFundamental>;
  multiples: Record<string, { peMedian: number; count: number }>;
}

let cache: Meta | null = null;
const TTL_MS = 5 * 60 * 1000;

async function readJson<T>(name: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(path.join(process.cwd(), "data", name), "utf-8");
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function loadMarketMeta(): Promise<Meta> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache;
  const [companies, fundamentals, multiples] = await Promise.all([
    readJson<CompanyEntry[]>("companies.json", []),
    readJson<Record<string, CompanyFundamental>>("company_fundamentals.json", {}),
    readJson<Record<string, { peMedian: number; count: number }>>("sector_multiples.json", {}),
  ]);
  cache = { at: Date.now(), companies, fundamentals, multiples };
  return cache;
}

export async function getFundamental(symbol: string): Promise<CompanyFundamental | null> {
  const meta = await loadMarketMeta();
  return meta.fundamentals[symbol.toUpperCase()] ?? null;
}

export async function getSectorPE(sector: string): Promise<number | null> {
  if (!sector) return null;
  const meta = await loadMarketMeta();
  return meta.multiples[sector]?.peMedian ?? null;
}

export function sectorMapFromCompanies(companies: CompanyEntry[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const c of companies) {
    if (c.value && c.sector) map[c.value.toUpperCase()] = c.sector;
  }
  return map;
}
