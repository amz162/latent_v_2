#!/usr/bin/env python3
"""Task 133 — market news for the GLM evidence builder from the three
publishers the owner specified: Dawn, Business Recorder, The News
International — via their official RSS feeds (no scraping).

Writes the builder's cache files in the exact NewsItem shape
(data/cache/task111/news/market_national.json + market_international.json,
{"at": iso, "data": [items]}) plus a combined store at
data/news/market_news_latest.json for the app.

Dedup (owner requirement — no story may appear twice):
  1. same story URL, 2. same normalized headline, 3. near-duplicate
     headlines (token Jaccard >= 0.75) across publishers — the earliest
     published copy wins and keeps its own publisher as the shown source.
Every item carries its publisher name in `publisher` (source shown per news).

Classification: Dawn "world" feed defaults to international; everything
else defaults to national, and items whose headline/summary clearly
concern non-Pakistan macro (Fed, ECB, US/China/EU, Brent/WTI, gold) are
moved to international; Pakistan markers (SBP, IMF programme, rupee,
PSX/KSE, Islamabad, Pakistan) pin an item to national.
"""
from __future__ import annotations

import json
import re
import sys
import time
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / "data" / "cache" / "task111" / "news"
STORE_PATH = ROOT / "data" / "news" / "market_news_latest.json"
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0 Safari/537.36"}

FEEDS = [
    # (publisher, sourceId, url, default_category)
    ("Dawn", "rss_dawn_home", "https://www.dawn.com/feeds/home", "national"),
    ("Dawn", "rss_dawn_business", "https://www.dawn.com/feeds/business", "national"),
    ("Dawn", "rss_dawn_world", "https://www.dawn.com/feeds/world", "international"),
    ("Business Recorder", "rss_brecorder_latest", "https://www.brecorder.com/feeds/latest-news", "national"),
    ("Business Recorder", "rss_brecorder_business", "https://www.brecorder.com/feeds/business", "national"),
    ("The News International", "rss_thenews", "https://www.thenews.com.pk/rss/1/0", "national"),
]

PK_MARKERS = ("pakistan", "sbp", "state bank", "imf", "rupee", "psx", "kse", "karachi stock",
              "islamabad", "lahore", "karachi", "pkr", "shehbaz", "finance minister", "fbr", "ogra", "nepra")
INTL_MARKERS = ("federal reserve", "fed rate", "ecb", "bank of england", "us economy", "u.s. economy",
                "china economy", "brent", "wti", "opec", "gold price", "wall street", "nasdaq", "s&p 500",
                "european union", "trump tariff", "us tariff", "middle east", "iran oil")


def _text(el, tag):
    n = el.find(tag)
    return (n.text or "").strip() if n is not None and n.text else ""


def _clean(s: str) -> str:
    s = re.sub(r"<[^>]+>", " ", s or "")
    return re.sub(r"\s+", " ", s).strip()


def fetch_feed(publisher, source_id, url):
    r = requests.get(url, headers=UA, timeout=25)
    r.raise_for_status()
    root = ET.fromstring(r.content)
    items = []
    for it in root.iter("item"):
        title = _clean(_text(it, "title"))
        link = _text(it, "link")
        desc = _clean(_text(it, "description"))[:500]
        pub = _text(it, "pubDate")
        try:
            published = parsedate_to_datetime(pub).astimezone(timezone.utc).strftime("%Y-%m-%d") if pub else None
            published_full = parsedate_to_datetime(pub).astimezone(timezone.utc).isoformat() if pub else None
        except Exception:
            published, published_full = None, None
        if title:
            items.append({"headline": title, "url": link or None, "summary": desc,
                          "publishedAt": published, "publishedFull": published_full,
                          "publisher": publisher, "sourceId": source_id})
    return items


def classify(item, default):
    text = (item["headline"] + " " + item["summary"]).lower()
    if any(m in text for m in PK_MARKERS):
        return "national"
    if any(m in text for m in INTL_MARKERS):
        return "international"
    return default


def _norm_title(t: str) -> str:
    return re.sub(r"[^a-z0-9 ]", "", t.lower()).strip()


def _tokens(t: str) -> set:
    stop = {"the", "a", "an", "of", "to", "in", "on", "for", "and", "or", "as", "at", "by", "with", "from", "is", "are"}
    return {w for w in _norm_title(t).split() if w not in stop and len(w) > 2}


def dedup(items):
    """Earliest-published copy wins; returns (kept, dropped_count)."""
    items = sorted(items, key=lambda x: x["publishedFull"] or "9999")
    kept, seen_urls, seen_titles, token_sets = [], set(), set(), []
    dropped = 0
    for it in items:
        nt = _norm_title(it["headline"])
        toks = _tokens(it["headline"])
        if (it["url"] and it["url"] in seen_urls) or nt in seen_titles:
            dropped += 1
            continue
        if any(toks and prev and len(toks & prev) / max(1, len(toks | prev)) >= 0.75 for prev in token_sets):
            dropped += 1
            continue
        seen_urls.add(it["url"])
        seen_titles.add(nt)
        token_sets.append(toks)
        kept.append(it)
    return kept, dropped


def to_news_item(it, category, retrieved_at, idx):
    return {
        "recordId": f"rss:{it['sourceId']}:{idx}:{it['url'] or it['headline'][:40]}"[:120],
        "sourceId": it["sourceId"],
        "headline": it["headline"][:240],
        "publisher": it["publisher"],
        "url": it["url"],
        "publishedAt": it["publishedAt"],
        "retrievedAt": retrieved_at,
        "eventDatetime": None,
        "language": "en",
        "country": "PK" if category == "national" else "INTL",
        "companies": [],
        "symbols": [],
        "sectors": [],
        "eventCategory": "News",
        "summary": it["summary"],
        "sentiment": "uncertain",
        "materiality": "medium",
        "horizon": "unknown",
        "reliability": "established_publisher",
        "corroboratingSources": [],
        "conflictingCoverage": [],
        "dataQualityState": "partially_verified",
        "injectionFlagged": False,
    }


def main() -> int:
    retrieved_at = datetime.now(timezone.utc).isoformat()
    raw, failures = [], []
    for publisher, source_id, url, default in FEEDS:
        try:
            got = fetch_feed(publisher, source_id, url)
            for it in got:
                it["category"] = classify(it, default)
            raw.extend(got)
            print(f"{source_id}: {len(got)} items")
        except Exception as e:
            failures.append(f"{source_id}: {type(e).__name__} {str(e)[:80]}")
            print(f"{source_id}: FAILED {e}")
    by_cat = {"national": [], "international": []}
    total_dropped = 0
    for cat in by_cat:
        kept, dropped = dedup([i for i in raw if i["category"] == cat])
        total_dropped += dropped
        by_cat[cat] = [to_news_item(it, cat, retrieved_at, n) for n, it in enumerate(kept)]
        # newest first, cap at 25 per category (builder slices further)
        by_cat[cat].sort(key=lambda x: x["publishedAt"] or "", reverse=True)
        by_cat[cat] = by_cat[cat][:25]

    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    for cat, items in by_cat.items():
        (CACHE_DIR / f"market_{cat}.json").write_text(json.dumps({"at": retrieved_at, "data": items}, indent=1))
    STORE_PATH.parent.mkdir(parents=True, exist_ok=True)
    STORE_PATH.write_text(json.dumps({
        "generatedAt": retrieved_at,
        "sources": ["Dawn", "Business Recorder", "The News International"],
        "failures": failures,
        "duplicatesDropped": total_dropped,
        "national": by_cat["national"],
        "international": by_cat["international"],
    }, indent=1))
    print(f"news: national={len(by_cat['national'])} international={len(by_cat['international'])} "
          f"duplicates_dropped={total_dropped} failures={len(failures)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
