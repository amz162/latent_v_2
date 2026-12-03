import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Task 152 — Calendar tab data: upcoming/recent company RESULTS
 * (CompanyAnnouncement kind="result") and DIVIDEND announcements
 * (DividendPayout) in one payload. No actor needed — this is public
 * market information already shown elsewhere on the platform.
 *
 * Windows: results −7d..+30d around today (publishedAt), dividends
 * −30d..+60d (announcedDate, an ISO date string, so lexicographic
 * range comparison is chronological).
 */
export async function GET() {
  try {
    const now = Date.now();
    const day = 24 * 3600 * 1000;
    const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

    const [results, dividends] = await Promise.all([
      db.companyAnnouncement.findMany({
        where: {
          kind: "result",
          publishedAt: { gte: new Date(now - 7 * day), lte: new Date(now + 30 * day) },
        },
        orderBy: { publishedAt: "asc" },
        take: 60,
        select: { symbol: true, company: true, title: true, publishedAt: true, url: true },
      }),
      db.dividendPayout.findMany({
        where: { announcedDate: { gte: isoDay(now - 30 * day), lte: isoDay(now + 60 * day) } },
        orderBy: { announcedDate: "asc" },
        take: 60,
        select: { symbol: true, company: true, announcement: true, announcedDate: true, bookClosure: true },
      }),
    ]);

    return NextResponse.json({
      results: results.map((r) => ({
        symbol: r.symbol,
        company: r.company,
        title: r.title,
        publishedAt: r.publishedAt ? r.publishedAt.toISOString() : null,
        url: r.url,
      })),
      dividends: dividends.map((d) => ({
        symbol: d.symbol,
        company: d.company,
        announcement: d.announcement,
        announcedDate: d.announcedDate,
        bookClosure: d.bookClosure,
      })),
    });
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message ?? e) }, { status: 500 });
  }
}
