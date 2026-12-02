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

// Task 135 — staleness self-heal: if the DB metadata is older than 24h
// (e.g. the daemon missed a night), kick off ONE background refresh
// (the feed script's `meta` one-shot) at most once per hour. Requests
// are never blocked on it — they keep serving the DB copy.
let lastKick = 0;
async function kickRefreshIfStale(newestUpdate: Date | null): Promise<void> {
  try {
    if (!newestUpdate) return;
    if (Date.now() - newestUpdate.getTime() < 24 * 3600 * 1000) return;
    if (Date.now() - lastKick < 3600 * 1000) return;
    lastKick = Date.now();
    const { spawn } = await import("child_process");
    const pathMod = await import("path");
    const child = spawn(
      pathMod.join(process.cwd(), ".venv-feed", "bin", "python"),
      ["scripts/task133_feed.py", "meta"],
      { cwd: process.cwd(), detached: true, stdio: "ignore" }
    );
    child.unref();
  } catch { /* self-heal is best-effort */ }
}

export async function loadMarketMeta(): Promise<Meta> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache;
  // Task 135 — DB first (ListedSymbol / CompanyFundamental /
  // SectorMultiple, upserted nightly by the feed daemon); the JSON files
  // are the fallback if the tables are empty.
  try {
    const { db } = await import("@/lib/db");
    const [symRows, fundRows, multRows] = await Promise.all([
      db.listedSymbol.findMany({ select: { symbol: true, name: true, sector: true, updatedAt: true } }),
      db.companyFundamental.findMany(),
      db.sectorMultiple.findMany(),
    ]);
    const newest = symRows.reduce<Date | null>(
      (acc, r) => (r.updatedAt && (!acc || r.updatedAt > acc) ? r.updatedAt : acc),
      null
    );
    void kickRefreshIfStale(newest);
    if (symRows.length) {
      const companies: CompanyEntry[] = symRows.map((r) => ({
        value: r.symbol, label: r.name, sector: r.sector || undefined,
      }));
      const fundamentals: Record<string, CompanyFundamental> = {};
      for (const r of fundRows) {
        fundamentals[r.symbol] = {
          name: r.name, sector: r.sector, price: r.price, pe: r.pe,
          marketCap: r.marketCap, shares: r.shares, dividendYield: r.dividendYield,
        };
      }
      const multiples: Record<string, { peMedian: number; count: number }> = {};
      for (const r of multRows) multiples[r.sector] = { peMedian: r.peMedian, count: r.count };
      cache = { at: Date.now(), companies, fundamentals, multiples };
      return cache;
    }
  } catch { /* fall through to the JSON files */ }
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
