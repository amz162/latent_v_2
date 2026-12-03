"use client";

import { useCallback, useEffect, useState } from "react";
import { actorHeaders } from "@/lib/latent/actor-client";
import { StockSearch } from "./StockSearch";

/**
 * Task 152 — Community tab.
 *
 * Har stock par log apna view dete hain; view (symbol + stance) record
 * ho jata hai aur 30 din baad score milta hai — points se level banta
 * hai (Naya Khiladi → Bara Khiladi), taake sab ko khud idea ho jaye
 * kon naya hai aur kon bara khiladi. Community sab ke liye open hai;
 * post karne ke liye sirf aik handle chahiye.
 */

type Level = { key: string; label: string; nextAt: number | null };
type CallInfo = {
  id: string; symbol: string; stance: string; priceAtCall: number;
  callDate: string; horizonDays: number; status: string;
  outcomePct: number | null; points: number | null;
};
type Post = {
  id: string; actorId: string; handle: string; symbol: string | null;
  body: string; callId: string | null; createdAt: string;
  level: Level | null; points: number | null; call: CallInfo | null;
};
type LeaderRow = {
  actorId: string; handle: string; points: number; level: Level;
  callsTotal: number; callsScored: number; callsHit: number; hitRate: number | null;
};
type Profile = {
  actorId: string; handle: string; referralCode: string; points: number;
  level: Level; callsTotal: number; callsScored: number; callsHit: number;
  hitRate: number | null; createdAt: string;
};
type MyCall = CallInfo & { scoredAt: string | null; createdAt: string };

const fmt = (n: number | null | undefined, d = 2) =>
  n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
const pct = (n: number | null | undefined) =>
  n == null ? "—" : `${n > 0 ? "+" : ""}${fmt(n)}%`;
function timeStr(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-PK", {
      timeZone: "Asia/Karachi", day: "numeric", month: "short",
      hour: "numeric", minute: "2-digit",
    });
  } catch { return iso; }
}
function stanceChip(stance: string) {
  return stance === "BULLISH"
    ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/30"
    : "bg-[#FF5252]/15 text-[#FF5252] border-[#FF5252]/30";
}
function LevelChip({ level }: { level: Level | null }) {
  if (!level) return null;
  return (
    <span className="inline-block rounded-md border border-[#7C4DFF]/30 bg-[#7C4DFF]/10 text-[#B79CFF] px-1.5 py-0.5 text-[10px] font-medium">
      {level.label}
    </span>
  );
}

export function CommunityView() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [myCalls, setMyCalls] = useState<MyCall[]>([]);
  const [referralCount, setReferralCount] = useState(0);
  const [posts, setPosts] = useState<Post[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [handleInput, setHandleInput] = useState("");
  const [handleBusy, setHandleBusy] = useState(false);
  const [handleMsg, setHandleMsg] = useState<string | null>(null);

  const [symbol, setSymbol] = useState("");
  const [stance, setStance] = useState<"BULLISH" | "BEARISH" | null>(null);
  const [body, setBody] = useState("");
  const [posting, setPosting] = useState(false);
  const [postMsg, setPostMsg] = useState<string | null>(null);

  const loadProfile = useCallback(async () => {
    try {
      const r = await fetch("/api/community/profile", { headers: actorHeaders() });
      const j = await r.json();
      setProfile(j.profile ?? null);
      setMyCalls(j.calls ?? []);
      setReferralCount(j.referralCount ?? 0);
    } catch { /* feed still loads */ }
  }, []);

  const loadFeed = useCallback(async () => {
    try {
      const r = await fetch("/api/community", { headers: actorHeaders() });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setPosts(j.posts ?? []);
      setLeaderboard(j.leaderboard ?? []);
    } catch (e: any) {
      setError(String(e?.message ?? e));
    }
  }, []);

  useEffect(() => {
    (async () => {
      setLoading(true);
      await Promise.all([loadProfile(), loadFeed()]);
      setLoading(false);
    })();
  }, [loadProfile, loadFeed]);

  // Capture ?ref=CODE so a shared link credits the referrer at signup.
  useEffect(() => {
    try {
      const ref = new URLSearchParams(window.location.search).get("ref");
      if (ref) {
        window.localStorage.setItem("latent_ref", ref);
        document.cookie = `ref=${encodeURIComponent(ref)}; path=/; max-age=${60 * 60 * 24 * 30}`;
      }
    } catch { /* ignore */ }
  }, []);

  const createHandle = async () => {
    setHandleBusy(true);
    setHandleMsg(null);
    try {
      let ref: string | null = null;
      try { ref = window.localStorage.getItem("latent_ref"); } catch { /* ignore */ }
      const r = await fetch("/api/community/profile", {
        method: "POST",
        headers: { ...actorHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ handle: handleInput.trim(), ref }),
      });
      const j = await r.json();
      if (r.status === 409 || j.error === "handle_taken") {
        setHandleMsg("Ye handle pehle se kisi ke paas hai — koi aur chun lein.");
        return;
      }
      if (!r.ok) {
        setHandleMsg(j.message || "Handle nahi ban saka — 3–20 characters, sirf letters, numbers aur _ rakhein.");
        return;
      }
      setProfile(j.profile);
      setHandleMsg(null);
      await loadFeed();
    } catch {
      setHandleMsg("Network ka masla hai, dobara koshish karein.");
    } finally {
      setHandleBusy(false);
    }
  };

  const submitPost = async () => {
    if (!body.trim()) { setPostMsg("Kuch likhna zaroori hai."); return; }
    setPosting(true);
    setPostMsg(null);
    try {
      const r = await fetch("/api/community", {
        method: "POST",
        headers: { ...actorHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({
          body: body.trim(),
          symbol: symbol || undefined,
          stance: symbol && stance ? stance : undefined,
        }),
      });
      const j = await r.json();
      if (r.status === 409 && j.needsHandle) {
        setPostMsg("Pehle upar apna handle banayein, phir post karein.");
        return;
      }
      if (!r.ok) {
        setPostMsg(j.error === "price_not_found"
          ? "Is stock ki price nahi mili — view record nahi ho saka."
          : "Post nahi ho saka, dobara koshish karein.");
        return;
      }
      setBody("");
      setStance(null);
      setPostMsg(symbol && stance ? "Post ho gaya — aap ka view record ho gaya hai." : "Post ho gaya.");
      await Promise.all([loadFeed(), loadProfile()]);
    } catch {
      setPostMsg("Network ka masla hai, dobara koshish karein.");
    } finally {
      setPosting(false);
    }
  };

  const progress = profile
    ? profile.level.nextAt == null
      ? 100
      : Math.min(100, Math.round((profile.points / profile.level.nextAt) * 100))
    : 0;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-[#F4F7FB]">Community</h2>
        <p className="text-sm text-[#94A3B8] mt-0.5">
          Stocks par apna view dein aur dusron ke views parhein — har view record hota hai aur score milta hai, is liye yahan sab ka asal record sab ke samne hai.
        </p>
      </div>

      {loading && <div className="text-sm text-[#94A3B8] py-8 text-center">Loading…</div>}
      {error && <div className="rounded-xl border border-[#FF5252]/30 bg-[#FF5252]/10 text-[#FF5252] text-sm p-4">{error}</div>}

      {!loading && !profile && (
        <div className="rounded-xl border border-[#00E676]/30 bg-[#00E676]/5 p-4">
          <div className="text-sm font-semibold text-[#F4F7FB] mb-1">Pehle apna handle banayein</div>
          <p className="text-sm text-[#94A3B8] mb-3">
            Handle aap ki pehchan hai — isi naam se aap ke views record honge aur points milenge. Baghair handle ke aap sirf parh sakte hain.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={handleInput}
              onChange={(e) => setHandleInput(e.target.value)}
              placeholder="masalan: karachi_bull"
              maxLength={20}
              className="min-w-0 flex-1 sm:flex-none sm:w-72 rounded-md bg-[#0A0E1A] border border-white/[0.12] text-[#F4F7FB] text-sm px-3 py-2 outline-none focus:border-[#00E676]/50"
            />
            <button
              onClick={createHandle}
              disabled={handleBusy || handleInput.trim().length < 3}
              className="px-4 py-2 rounded-lg bg-[#00E676] text-[#0A0E1A] text-sm font-semibold hover:opacity-90 disabled:opacity-40"
            >
              {handleBusy ? "Ban raha hai…" : "Handle banayein"}
            </button>
          </div>
          <p className="text-xs text-[#64748B] mt-2">3–20 characters — sirf letters, numbers aur underscore (_).</p>
          {handleMsg && <p className="text-sm text-[#FFC107] mt-2">{handleMsg}</p>}
        </div>
      )}

      {!loading && profile && (
        <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <div className="text-xs text-[#94A3B8]">Aap ka handle</div>
              <div className="text-lg font-semibold text-[#F4F7FB]">@{profile.handle}</div>
            </div>
            <LevelChip level={profile.level} />
            <div className="ms-auto flex flex-wrap gap-4 text-center">
              <div>
                <div className="text-[11px] text-[#94A3B8]">Points</div>
                <div className="text-sm font-semibold text-[#F4F7FB]">{profile.points}</div>
              </div>
              <div>
                <div className="text-[11px] text-[#94A3B8]">Hit rate</div>
                <div className="text-sm font-semibold text-[#F4F7FB]">
                  {profile.hitRate == null ? "—" : `${profile.hitRate}%`}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#94A3B8]">Views scored</div>
                <div className="text-sm font-semibold text-[#F4F7FB]">
                  {profile.callsScored} / {profile.callsTotal}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#94A3B8]">Referrals</div>
                <div className="text-sm font-semibold text-[#F4F7FB]">{referralCount}</div>
              </div>
            </div>
          </div>
          <div className="mt-3">
            <div className="flex justify-between text-[11px] text-[#94A3B8] mb-1">
              <span>{profile.level.label}</span>
              <span>{profile.level.nextAt == null ? "Sab se bara level — mubarak!" : `Agla level ${profile.level.nextAt} points par`}</span>
            </div>
            <div className="h-2 rounded-full bg-white/5 overflow-hidden">
              <div className="h-full bg-[#00E676] rounded-full" style={{ width: `${progress}%` }} />
            </div>
          </div>
          <p className="text-xs text-[#64748B] mt-3">
            Aap ka referral code: <span className="text-[#C6D2E3] font-mono">{profile.referralCode}</span> — doston ko bhejein, un ke handle banne par aap ka referral ginna jayega.
          </p>
          {myCalls.length > 0 && (
            <div className="mt-3 border-t border-white/5 pt-3">
              <div className="text-xs font-medium text-[#94A3B8] mb-2">Meray recorded views</div>
              <div className="flex flex-wrap gap-1.5">
                {myCalls.map((c) => (
                  <span key={c.id} className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${stanceChip(c.stance)}`}>
                    <span className="font-semibold text-[#F4F7FB]">{c.symbol}</span>
                    {c.stance === "BULLISH" ? "Tezi" : "Mandi"} · Rs {fmt(c.priceAtCall)}
                    {c.status === "SCORED"
                      ? <span className="text-[#C6D2E3]">· {pct(c.outcomePct)} · {c.points != null && c.points > 0 ? `+${c.points}` : c.points} pts</span>
                      : <span className="text-[#94A3B8]">· score baqi</span>}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Composer */}
      <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
        <div className="text-sm font-semibold text-[#F4F7FB] mb-2">Apna view dein</div>
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <StockSearch
            value={symbol}
            onChange={(s) => setSymbol(s || "")}
            placeholder="Stock chunein (ikhtiyari)"
            className="min-w-0 flex-1 sm:flex-none sm:w-80"
          />
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setStance(stance === "BULLISH" ? null : "BULLISH")}
              disabled={!symbol}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold border disabled:opacity-40 ${stance === "BULLISH" ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/30" : "bg-white/5 text-[#94A3B8] border-white/10"}`}
            >
              Tezi (Bullish)
            </button>
            <button
              onClick={() => setStance(stance === "BEARISH" ? null : "BEARISH")}
              disabled={!symbol}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold border disabled:opacity-40 ${stance === "BEARISH" ? "bg-[#FF5252]/15 text-[#FF5252] border-[#FF5252]/30" : "bg-white/5 text-[#94A3B8] border-white/10"}`}
            >
              Mandi (Bearish)
            </button>
          </div>
        </div>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={500}
          rows={3}
          placeholder="Apni rai likhein — wajah ke saath likhein ge to dusron ko zyada faida hoga…"
          className="w-full rounded-md bg-[#0A0E1A] border border-white/[0.12] text-[#F4F7FB] text-sm px-3 py-2 outline-none focus:border-[#00E676]/50 resize-y"
        />
        <div className="flex flex-wrap items-center gap-3 mt-2">
          <button
            onClick={submitPost}
            disabled={posting || !body.trim()}
            className="px-4 py-2 rounded-lg bg-[#00E676] text-[#0A0E1A] text-sm font-semibold hover:opacity-90 disabled:opacity-40"
          >
            {posting ? "Post ho raha hai…" : "Post karein"}
          </button>
          <span className="text-xs text-[#64748B]">{body.length}/500</span>
          {postMsg && <span className="text-sm text-[#FFC107]">{postMsg}</span>}
        </div>
        <p className="text-xs text-[#64748B] mt-2">View record ho jata hai — 30 din baad score milega</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Feed */}
        <div className="lg:col-span-2 space-y-3">
          <div className="text-sm font-semibold text-[#F4F7FB]">Taaza posts</div>
          {!loading && posts.length === 0 && (
            <p className="text-sm text-[#94A3B8] py-4 text-center">Abhi koi post nahi — pehli post aap karein.</p>
          )}
          {posts.map((p) => (
            <div key={p.id} className="rounded-xl border border-white/10 bg-[#111726] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-[#F4F7FB] text-sm">@{p.handle}</span>
                <LevelChip level={p.level} />
                {p.symbol && (
                  <span className="inline-block rounded-md border border-white/10 bg-white/5 text-[#F4F7FB] px-2 py-0.5 text-xs font-semibold">
                    {p.symbol}
                  </span>
                )}
                {p.call && (
                  <span className={`inline-block rounded-md border px-2 py-0.5 text-xs font-semibold ${stanceChip(p.call.stance)}`}>
                    {p.call.stance === "BULLISH" ? "Tezi" : "Mandi"} · Rs {fmt(p.call.priceAtCall)}
                  </span>
                )}
                <span className="ms-auto text-xs text-[#64748B]">{timeStr(p.createdAt)}</span>
              </div>
              <p className="mt-2 text-sm text-[#C6D2E3] leading-relaxed whitespace-pre-wrap">{p.body}</p>
              {p.call && p.call.status === "SCORED" && (
                <p className="mt-2 text-xs text-[#94A3B8]">
                  Result: {pct(p.call.outcomePct)} · {p.call.points != null && p.call.points > 0 ? `+${p.call.points}` : p.call.points} points mile
                </p>
              )}
            </div>
          ))}
        </div>

        {/* Leaderboard */}
        <div className="rounded-xl border border-white/10 bg-[#111726] p-4 h-fit">
          <div className="text-sm font-semibold text-[#F4F7FB] mb-1">Leaderboard</div>
          <p className="text-xs text-[#64748B] mb-3">Points scored views se milte hain — sahi view par +10/+20, ghalat par −5.</p>
          {leaderboard.length === 0 && <p className="text-sm text-[#94A3B8]">Abhi koi khiladi nahi.</p>}
          <ul className="space-y-2">
            {leaderboard.map((r, i) => (
              <li key={r.actorId} className="flex items-center gap-2 text-sm">
                <span className="w-6 text-[#64748B] font-mono text-xs">{i + 1}.</span>
                <span className="font-medium text-[#F4F7FB] truncate">@{r.handle}</span>
                <LevelChip level={r.level} />
                <span className="ms-auto text-right">
                  <span className="text-[#F4F7FB] font-semibold">{r.points}</span>
                  <span className="text-[#64748B] text-xs"> pts</span>
                  <span className="block text-[11px] text-[#64748B]">
                    hit {r.hitRate == null ? "—" : `${r.hitRate}%`}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
