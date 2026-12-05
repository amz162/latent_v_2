"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { actorHeaders, levelFor } from "@/lib/latent/actor-client";
import { useI18n } from "@/lib/latent/i18n";
import { StockSearch } from "./StockSearch";
import { Loader3D } from "@/components/latent/Loader3D";

// Task 168 — empty states use the curated 3D ICON pack
// (/icons3d/*.webp): the user found live 3D candles ugly in empty
// places, so Fx3D no longer mounts anywhere in this view.

/**
 * Task 157 — Community v2.
 *
 * No handle picker: har user ko account ke saath aik display name aur
 * aik avatar (10 cool avatars mein se random) khud allot hota hai.
 * Do qisam ki posts: (1) Trade Call — symbol + Long/Short + entry/SL/TP,
 * jo live track ho kar score aur ranking deti hai; (2) Discussion —
 * saada post sawal/concern ke liye. Har post par upvote/downvote aur
 * comments. Purani 30-din wali stance posts khatam.
 */

type CallInfo = {
  id: string;
  direction: "LONG" | "SHORT";
  entry: number;
  stopLoss: number;
  takeProfit: number;
  rMultiple: number | null;
  status: "OPEN" | "TP_HIT" | "SL_HIT" | "CANCELLED";
  points: number | null;
  currentPrice: number | null;
  distTpPct: number | null;
  distSlPct: number | null;
};
type FeedPost = {
  id: string;
  kind: "DISCUSSION" | "CALL";
  body: string;
  symbol: string | null;
  createdAt: string;
  authorName: string;
  authorAvatar: number;
  score: number;
  myVote: number;
  commentCount: number;
  call?: CallInfo | null;
};
type Profile = {
  displayName: string;
  avatarIndex: number;
  points: number;
  level: unknown;
  callsTotal: number;
  callsScored: number;
  callsHit: number;
  referralCode: string;
};
type LeaderRow = {
  displayName: string;
  avatarIndex: number;
  points: number;
  callsHit: number;
  callsScored: number;
};
type CommentRow = {
  id: string;
  body: string;
  authorName: string;
  authorAvatar: number;
  createdAt: string;
};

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
const postHeaders = () => ({ ...actorHeaders(), "Content-Type": "application/json" });

/* ---------------- Avatars (10, random-allotted, index 0-9) ---------------- */

const AVATAR_GRADIENTS: [string, string][] = [
  ["#059669", "#0D9488"], // bull — emerald/teal
  ["#E11D48", "#F97316"], // bear — rose/orange
  ["#0284C7", "#2563EB"], // falcon — sky/blue
  ["#7C3AED", "#DB2777"], // wolf — violet/pink
  ["#D97706", "#EA580C"], // tiger — amber/orange
  ["#0891B2", "#22D3EE"], // eagle — cyan
  ["#CA8A04", "#F59E0B"], // lion — gold
  ["#4F46E5", "#06B6D4"], // hawk — indigo/cyan
  ["#334155", "#7C4DFF"], // panther — slate/violet
  ["#EA580C", "#DC2626"], // fox — orange/red
];

const DARK = "#0B1220";
const AVATAR_GLYPHS: ReactNode[] = [
  // 0 — Bull: horns + head
  (<>
    <path d="M9 13c4.5 1 8 3.8 9.6 7.4L24 18l5.4 2.4C31 16.8 34.5 14 39 13c.9 5.4-1 10-4.2 12.8.3 4.4-3.4 9.2-11 9.2s-11.3-4.8-11-9.2C10 23 8.1 18.4 9 13z" />
    <circle cx="18.6" cy="27" r="1.7" fill={DARK} opacity="0.6" />
    <circle cx="29.4" cy="27" r="1.7" fill={DARK} opacity="0.6" />
  </>),
  // 1 — Bear: ears + round head
  (<>
    <circle cx="14.5" cy="14.5" r="5.5" />
    <circle cx="33.5" cy="14.5" r="5.5" />
    <circle cx="24" cy="26" r="12" />
    <ellipse cx="24" cy="29.5" rx="5.5" ry="4.2" fill={DARK} opacity="0.35" />
    <circle cx="19" cy="23.5" r="1.6" fill={DARK} opacity="0.65" />
    <circle cx="29" cy="23.5" r="1.6" fill={DARK} opacity="0.65" />
  </>),
  // 2 — Falcon: swept wings + head
  (<>
    <path d="M24 36L6 15l9 3.4L24 10l9 8.4L42 15z" />
    <circle cx="24" cy="24" r="2.2" fill={DARK} opacity="0.45" />
  </>),
  // 3 — Wolf: angular head
  (<>
    <path d="M11 9l8.5 4.6c1.4-.7 2.9-1 4.5-1s3.1.3 4.5 1L37 9l-1.6 10.2c.7 5.4-3.4 12-11.4 14.8C16 31.2 11.9 24.6 12.6 19.2z" />
    <circle cx="18.8" cy="23" r="1.6" fill={DARK} opacity="0.6" />
    <circle cx="29.2" cy="23" r="1.6" fill={DARK} opacity="0.6" />
    <path d="M24 28.5l-2.4 3h4.8z" fill={DARK} opacity="0.6" />
  </>),
  // 4 — Tiger: head + stripes
  (<>
    <circle cx="24" cy="25" r="12.5" />
    <path d="M17 14.5l2.5 4M24 12.8v4.4M31 14.5l-2.5 4" stroke={DARK} strokeWidth="2.2" strokeLinecap="round" opacity="0.55" fill="none" />
    <circle cx="19" cy="24" r="1.7" fill={DARK} opacity="0.65" />
    <circle cx="29" cy="24" r="1.7" fill={DARK} opacity="0.65" />
    <ellipse cx="24" cy="30" rx="4.4" ry="3.2" fill={DARK} opacity="0.3" />
  </>),
  // 5 — Eagle: crown wings + beak
  (<>
    <path d="M24 7l4.2 8.4L41 11l-6.4 10.6C32.8 25.4 28.8 28 24 28s-8.8-2.6-10.6-6.4L7 11l12.8 4.4z" />
    <path d="M24 30l-3.4 5.4h6.8z" />
    <circle cx="20" cy="19" r="1.5" fill={DARK} opacity="0.6" />
    <circle cx="28" cy="19" r="1.5" fill={DARK} opacity="0.6" />
  </>),
  // 6 — Lion: mane + face
  (<>
    <circle cx="24" cy="24" r="15" opacity="0.45" />
    <circle cx="24" cy="24" r="10" />
    <circle cx="20" cy="22.4" r="1.5" fill={DARK} opacity="0.65" />
    <circle cx="28" cy="22.4" r="1.5" fill={DARK} opacity="0.65" />
    <path d="M24 26.4l-2.2 2.8h4.4z" fill={DARK} opacity="0.6" />
  </>),
  // 7 — Hawk: strike bolt-wing
  (<>
    <path d="M29 6L11 29h9.5L17 42L37 19h-9.5z" />
  </>),
  // 8 — Panther: sleek head
  (<>
    <path d="M9.5 13.5L18 15.6c1.9-1.1 3.9-1.7 6-1.7s4.1.6 6 1.7l8.5-2.1-2.1 8.6c.6 6.2-4.6 12.9-12.4 12.9S8.9 28.3 9.5 22.1z" />
    <path d="M16.5 24.5c1.4-1.2 3-1.2 4.4 0M27.1 24.5c1.4-1.2 3-1.2 4.4 0" stroke={DARK} strokeWidth="1.9" strokeLinecap="round" fill="none" opacity="0.65" />
  </>),
  // 9 — Fox: ears + pointed chin
  (<>
    <path d="M10.5 8.5l9.3 5.2c1.3-.6 2.7-.9 4.2-.9s2.9.3 4.2.9l9.3-5.2-1.9 12.3C34.8 26.6 30.4 32.4 24 35.5c-6.4-3.1-10.8-8.9-11.6-14.7z" />
    <path d="M24 35.5c-2.8-1.4-5.2-3.4-7-5.7h14c-1.8 2.3-4.2 4.3-7 5.7z" opacity="0.5" />
    <circle cx="18.6" cy="23" r="1.6" fill={DARK} opacity="0.65" />
    <circle cx="29.4" cy="23" r="1.6" fill={DARK} opacity="0.65" />
  </>),
];

export function Avatar({ index, size = 36 }: { index: number; size?: number }) {
  const i = ((Math.trunc(index) % 10) + 10) % 10;
  const [a, b] = AVATAR_GRADIENTS[i];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      className="rounded-full shrink-0"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`avg-${i}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={a} />
          <stop offset="100%" stopColor={b} />
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="24" fill={`url(#avg-${i})`} />
      <g fill="#FFFFFF">{AVATAR_GLYPHS[i]}</g>
    </svg>
  );
}

/* ---------------- small pieces ---------------- */

function LevelChip({ points }: { points: number }) {
  const level = levelFor(points);
  return (
    <span className="inline-block rounded-md border border-[#7C4DFF]/30 bg-[#7C4DFF]/10 text-[#B79CFF] px-1.5 py-0.5 text-[10px] font-medium">
      {level.label}
    </span>
  );
}

function statusChip(status: CallInfo["status"], t: (k: string) => string) {
  const map: Record<CallInfo["status"], { cls: string; label: string }> = {
    OPEN: { cls: "bg-sky-500/15 text-sky-300 border-sky-400/30", label: t("comm2.status_open") },
    TP_HIT: { cls: "bg-emerald-500/15 text-emerald-300 border-emerald-400/30", label: t("comm2.status_tp") },
    SL_HIT: { cls: "bg-red-500/15 text-red-300 border-red-400/30", label: t("comm2.status_sl") },
    CANCELLED: { cls: "bg-white/10 text-[#94A3B8] border-white/15", label: t("comm2.status_cancelled") },
  };
  const s = map[status];
  return (
    <span className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-semibold ${s.cls}`}>
      {s.label}
    </span>
  );
}

/* ---------------- main view ---------------- */

export function CommunityView() {
  const t = useI18n((s) => s.t);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [feed, setFeed] = useState<FeedPost[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Composer
  const [mode, setMode] = useState<"CALL" | "DISCUSSION">("CALL");
  const [symbol, setSymbol] = useState("");
  const [direction, setDirection] = useState<"LONG" | "SHORT">("LONG");
  const [entry, setEntry] = useState("");
  const [stopLoss, setStopLoss] = useState("");
  const [takeProfit, setTakeProfit] = useState("");
  const [note, setNote] = useState("");
  const [discSymbol, setDiscSymbol] = useState("");
  const [discBody, setDiscBody] = useState("");
  const [posting, setPosting] = useState(false);
  const [postMsg, setPostMsg] = useState<string | null>(null);
  const [postErr, setPostErr] = useState<string | null>(null);

  // Comments (per post)
  const [openComments, setOpenComments] = useState<Record<string, CommentRow[] | undefined>>({});
  const [commentDraft, setCommentDraft] = useState<Record<string, string>>({});
  const [commentBusy, setCommentBusy] = useState<Record<string, boolean>>({});
  const [cancelling, setCancelling] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/community", { headers: actorHeaders() });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setProfile(j.profile ?? null);
      setFeed(j.feed ?? []);
      setLeaderboard(j.leaderboard ?? []);
      setError(null);
    } catch (e: any) {
      setError(String(e?.message ?? e));
    }
  }, []);

  useEffect(() => {
    (async () => {
      setLoading(true);
      await load();
      setLoading(false);
    })();
  }, [load]);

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

  /* ---- trade-call maths ---- */
  const e = parseFloat(entry), sl = parseFloat(stopLoss), tp = parseFloat(takeProfit);
  const allNums = [e, sl, tp].every((n) => Number.isFinite(n) && n > 0);
  const risk = direction === "LONG" ? e - sl : sl - e;
  const reward = direction === "LONG" ? tp - e : e - tp;
  const rrValid = allNums && risk > 0 && reward > 0;
  const rr = rrValid ? reward / risk : null;
  const showInvalidHint = allNums && !rrValid;

  const submitCall = async () => {
    setPostErr(null);
    setPostMsg(null);
    if (!symbol) { setPostErr(t("comm2.symbol_required")); return; }
    if (!allNums) { setPostErr(t("comm2.numbers_required")); return; }
    if (!rrValid) {
      setPostErr(direction === "LONG" ? t("comm2.rr_invalid_long") : t("comm2.rr_invalid_short"));
      return;
    }
    setPosting(true);
    try {
      const r = await fetch("/api/community", {
        method: "POST",
        headers: postHeaders(),
        body: JSON.stringify({
          kind: "CALL",
          symbol,
          direction,
          entry: e,
          stopLoss: sl,
          takeProfit: tp,
          body: note.trim() || undefined,
        }),
      });
      const j = await r.json();
      if (!r.ok) { setPostErr(j.error || t("comm.post_failed")); return; }
      setSymbol("");
      setEntry("");
      setStopLoss("");
      setTakeProfit("");
      setNote("");
      setPostMsg(t("comm2.posted_call"));
      await load();
    } catch {
      setPostErr(t("comm.network_error"));
    } finally {
      setPosting(false);
    }
  };

  const submitDiscussion = async () => {
    setPostErr(null);
    setPostMsg(null);
    if (!discBody.trim()) { setPostErr(t("comm.body_required")); return; }
    setPosting(true);
    try {
      const r = await fetch("/api/community", {
        method: "POST",
        headers: postHeaders(),
        body: JSON.stringify({
          kind: "DISCUSSION",
          body: discBody.trim(),
          symbol: discSymbol || undefined,
        }),
      });
      const j = await r.json();
      if (!r.ok) { setPostErr(j.error || t("comm.post_failed")); return; }
      setDiscBody("");
      setDiscSymbol("");
      setPostMsg(t("comm.posted"));
      await load();
    } catch {
      setPostErr(t("comm.network_error"));
    } finally {
      setPosting(false);
    }
  };

  /* ---- votes ---- */
  const vote = async (post: FeedPost, dir: 1 | -1) => {
    const next = post.myVote === dir ? 0 : dir;
    const delta = next - post.myVote;
    setFeed((f) => f.map((p) => (p.id === post.id ? { ...p, myVote: next, score: p.score + delta } : p)));
    try {
      const r = await fetch("/api/community/vote", {
        method: "POST",
        headers: postHeaders(),
        body: JSON.stringify({ postId: post.id, value: next }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setFeed((f) => f.map((p) => (p.id === post.id ? { ...p, score: j.score } : p)));
    } catch {
      setFeed((f) => f.map((p) => (p.id === post.id ? { ...p, myVote: post.myVote, score: post.score } : p)));
    }
  };

  /* ---- cancel my call ---- */
  const cancelCall = async (callId: string) => {
    setCancelling(callId);
    try {
      const r = await fetch("/api/community/cancel-call", {
        method: "POST",
        headers: postHeaders(),
        body: JSON.stringify({ callId }),
      });
      if (r.ok) await load();
    } catch { /* ignore */ } finally {
      setCancelling(null);
    }
  };

  /* ---- comments ---- */
  const toggleComments = async (post: FeedPost) => {
    if (openComments[post.id] !== undefined) {
      setOpenComments((m) => ({ ...m, [post.id]: undefined }));
      return;
    }
    setOpenComments((m) => ({ ...m, [post.id]: [] }));
    try {
      const r = await fetch(`/api/community/comments?postId=${encodeURIComponent(post.id)}`, {
        headers: actorHeaders(),
      });
      const j = await r.json();
      if (r.ok) setOpenComments((m) => ({ ...m, [post.id]: j.comments ?? [] }));
    } catch { /* ignore */ }
  };

  const submitComment = async (post: FeedPost) => {
    const body = (commentDraft[post.id] ?? "").trim();
    if (!body) return;
    setCommentBusy((m) => ({ ...m, [post.id]: true }));
    try {
      const r = await fetch("/api/community/comments", {
        method: "POST",
        headers: postHeaders(),
        body: JSON.stringify({ postId: post.id, body }),
      });
      const j = await r.json();
      if (!r.ok) return;
      setCommentDraft((m) => ({ ...m, [post.id]: "" }));
      setFeed((f) => f.map((p) => (p.id === post.id ? { ...p, commentCount: p.commentCount + 1 } : p)));
      const cr = await fetch(`/api/community/comments?postId=${encodeURIComponent(post.id)}`, {
        headers: actorHeaders(),
      });
      const cj = await cr.json();
      if (cr.ok) setOpenComments((m) => ({ ...m, [post.id]: cj.comments ?? [] }));
    } catch { /* ignore */ } finally {
      setCommentBusy((m) => ({ ...m, [post.id]: false }));
    }
  };

  const myName = profile?.displayName ?? null;
  const myCalls = feed.filter((p) => p.call && myName && p.authorName === myName);
  const level = profile ? levelFor(profile.points) : null;
  const progress = profile && level
    ? level.nextAt == null
      ? 100
      : Math.min(100, Math.round((profile.points / level.nextAt) * 100))
    : 0;

  const numInput = (
    label: string,
    value: string,
    set: (v: string) => void,
  ) => (
    <label className="block flex-1 min-w-[110px]">
      <span className="block text-[11px] text-[#94A3B8] mb-1">{label}</span>
      <input
        value={value}
        onChange={(ev) => set(ev.target.value.replace(/[^0-9.]/g, ""))}
        inputMode="decimal"
        placeholder="0.00"
        className="w-full rounded-md bg-[#0A0E1A] border border-white/[0.12] text-[#F4F7FB] text-sm px-3 py-2 outline-none focus:border-[#00E676]/50"
      />
    </label>
  );

  return (
    <div className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-xl font-semibold text-[#F4F7FB]">
          {t("comm.title")}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/emoji/speech.svg" alt="" className="h-6 w-6" />
        </h2>
        <p className="text-sm text-[#94A3B8] mt-0.5">{t("comm2.subtitle")}</p>
      </div>

      {loading && <Loader3D label={t("comm.loading")} />}
      {error && <div className="rounded-xl border border-[#FF5252]/30 bg-[#FF5252]/10 text-[#FF5252] text-sm p-4">{error}</div>}

      {/* My profile card — auto name + avatar, no picker */}
      {!loading && profile && (
        <div className="card-fun p-4">
          <div className="flex flex-wrap items-center gap-3">
            <Avatar index={profile.avatarIndex} size={52} />
            <div>
              <div className="text-lg font-semibold text-[#F4F7FB] leading-tight">{profile.displayName}</div>
              <LevelChip points={profile.points} />
            </div>
            <div className="ms-auto flex flex-wrap gap-4 text-center">
              <div>
                <div className="text-[11px] text-[#94A3B8]">{t("comm.points")}</div>
                <div className="text-sm font-semibold text-[#F4F7FB]">{profile.points}</div>
              </div>
              <div>
                <div className="text-[11px] text-[#94A3B8]">{t("comm2.record_label")}</div>
                <div className="text-sm font-semibold text-[#F4F7FB]">
                  {t("comm2.wins")} {profile.callsHit} · {t("comm2.losses")} {Math.max(0, profile.callsScored - profile.callsHit)}
                  <span className="text-[#64748B] font-normal"> / {profile.callsTotal}</span>
                </div>
              </div>
            </div>
          </div>
          {level && (
            <div className="mt-3">
              <div className="flex justify-between text-[11px] text-[#94A3B8] mb-1">
                <span>{level.label}</span>
                <span>{level.nextAt == null ? t("comm.max_level") : t("comm.next_level_prefix") + level.nextAt + t("comm.next_level_suffix")}</span>
              </div>
              <div className="h-2 rounded-full bg-white/5 overflow-hidden">
                <div className="h-full bg-[#00E676] rounded-full" style={{ width: `${progress}%` }} />
              </div>
            </div>
          )}
          <p className="text-xs text-[#64748B] mt-3">
            {t("comm.referral_prefix")}<span className="text-[#C6D2E3] font-mono">{profile.referralCode}</span>{t("comm2.referral_suffix")}
          </p>
          {myCalls.length > 0 && (
            <div className="mt-3 border-t border-white/5 pt-3">
              <div className="text-xs font-medium text-[#94A3B8] mb-2">{t("comm2.my_calls")}</div>
              <div className="flex flex-wrap gap-1.5">
                {myCalls.map((p) => (
                  <span
                    key={p.id}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${
                      p.call!.direction === "LONG"
                        ? "bg-[#00E676]/10 text-[#00E676] border-[#00E676]/25"
                        : "bg-[#FF5252]/10 text-[#FF5252] border-[#FF5252]/25"
                    }`}
                  >
                    <span className="font-semibold text-[#F4F7FB]">{p.symbol}</span>
                    {p.call!.direction} · Rs {fmt(p.call!.entry)}
                    <span className="text-[#C6D2E3]">· {p.call!.status.replace("_", " ")}</span>
                    {p.call!.points != null && (
                      <span>· {p.call!.points > 0 ? `+${p.call!.points}` : p.call!.points}{t("comm.pts_suffix")}</span>
                    )}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Composer — two modes */}
      <div className="card-fun p-4">
        <div className="flex gap-1.5 mb-3">
          {(["CALL", "DISCUSSION"] as const).map((m) => (
            <button
              key={m}
              onClick={() => { setMode(m); setPostErr(null); setPostMsg(null); }}
              className={`px-4 py-2 rounded-lg text-sm font-semibold border ${
                mode === m
                  ? "bg-[#00E676] text-[#0A0E1A] border-[#00E676]"
                  : "bg-white/5 text-[#94A3B8] border-white/10 hover:text-[#F4F7FB]"
              }`}
            >
              {m === "CALL" ? t("comm2.mode_call") : t("comm2.mode_discussion")}
            </button>
          ))}
        </div>

        {mode === "CALL" ? (
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <StockSearch
                value={symbol}
                onChange={(s) => setSymbol(s || "")}
                placeholder={t("comm2.symbol_pick")}
                className="min-w-0 flex-1 sm:flex-none sm:w-80"
              />
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setDirection("LONG")}
                  className={`px-3 py-2 rounded-md text-xs font-semibold border ${direction === "LONG" ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/40" : "bg-white/5 text-[#94A3B8] border-white/10"}`}
                >
                  {t("comm2.long")}
                </button>
                <button
                  onClick={() => setDirection("SHORT")}
                  className={`px-3 py-2 rounded-md text-xs font-semibold border ${direction === "SHORT" ? "bg-[#FF5252]/15 text-[#FF5252] border-[#FF5252]/40" : "bg-white/5 text-[#94A3B8] border-white/10"}`}
                >
                  {t("comm2.short")}
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {numInput(t("comm2.entry"), entry, setEntry)}
              {numInput(t("comm2.stop_loss"), stopLoss, setStopLoss)}
              {numInput(t("comm2.take_profit"), takeProfit, setTakeProfit)}
            </div>
            {rr != null && (
              <p className="text-xs mt-2 text-[#C6D2E3]">
                {t("comm2.rr_label")} <span className="font-semibold text-[#F4F7FB]">1 : {rr.toFixed(2)}</span>
              </p>
            )}
            {showInvalidHint && (
              <p className="text-xs mt-2 text-[#FFC107]">
                {direction === "LONG" ? t("comm2.rr_invalid_long") : t("comm2.rr_invalid_short")}
              </p>
            )}
            <label className="block mt-3">
              <span className="block text-[11px] text-[#94A3B8] mb-1">{t("comm2.note_optional")}</span>
              <textarea
                value={note}
                onChange={(ev) => setNote(ev.target.value)}
                maxLength={500}
                rows={2}
                placeholder={t("comm2.note_placeholder")}
                className="w-full rounded-md bg-[#0A0E1A] border border-white/[0.12] text-[#F4F7FB] text-sm px-3 py-2 outline-none focus:border-[#00E676]/50 resize-y"
              />
            </label>
            <div className="flex flex-wrap items-center gap-3 mt-3">
              <button
                onClick={submitCall}
                disabled={posting || !symbol || !rrValid}
                className="px-4 py-2 rounded-lg bg-[#00E676] text-[#0A0E1A] text-sm font-semibold hover:opacity-90 disabled:opacity-40"
              >
                {posting ? t("comm.posting") : t("comm2.post_call")}
              </button>
            </div>
          </div>
        ) : (
          <div>
            <div className="mb-2">
              <StockSearch
                value={discSymbol}
                onChange={(s) => setDiscSymbol(s || "")}
                placeholder={t("comm.stock_optional")}
                className="min-w-0 w-full sm:w-80"
              />
            </div>
            <textarea
              value={discBody}
              onChange={(ev) => setDiscBody(ev.target.value)}
              maxLength={500}
              rows={3}
              placeholder={t("comm2.discussion_placeholder")}
              className="w-full rounded-md bg-[#0A0E1A] border border-white/[0.12] text-[#F4F7FB] text-sm px-3 py-2 outline-none focus:border-[#00E676]/50 resize-y"
            />
            <div className="flex flex-wrap items-center gap-3 mt-2">
              <button
                onClick={submitDiscussion}
                disabled={posting || !discBody.trim()}
                className="px-4 py-2 rounded-lg bg-[#00E676] text-[#0A0E1A] text-sm font-semibold hover:opacity-90 disabled:opacity-40"
              >
                {posting ? t("comm.posting") : t("comm.post_btn")}
              </button>
              <span className="text-xs text-[#64748B]">{discBody.length}/500</span>
            </div>
          </div>
        )}
        {postErr && <p className="text-sm text-[#FF5252] mt-2">{postErr}</p>}
        {postMsg && <p className="text-sm text-[#00E676] mt-2">{postMsg}</p>}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Feed */}
        <div className="lg:col-span-2 space-y-3">
          <div className="text-sm font-semibold text-[#F4F7FB]">{t("comm.latest_posts")}</div>
          {!loading && feed.length === 0 && (
            <div className="flex flex-col items-center gap-2 py-6 text-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icons3d/chat.webp" alt="" className="h-[76px] w-[76px]" />
              <p className="text-sm text-[#94A3B8]">{t("fun.community_empty")}</p>
            </div>
          )}
          {feed.map((p) => {
            const comments = openComments[p.id];
            const isMine = myName != null && p.authorName === myName;
            return (
              <div
                key={p.id}
                className={`rounded-xl border bg-[#111726] p-4 ${
                  p.kind === "CALL"
                    ? p.call?.direction === "SHORT"
                      ? "border-[#FF5252]/35"
                      : "border-[#00E676]/35"
                    : "border-white/10"
                }`}
              >
                <div className="flex gap-3">
                  {/* vote column */}
                  <div className="flex flex-col items-center gap-0.5 pt-0.5 shrink-0">
                    <button
                      onClick={() => vote(p, 1)}
                      title={t("comm2.vote_up")}
                      aria-label={t("comm2.vote_up")}
                      className={`w-7 h-7 rounded-md text-sm leading-none border ${
                        p.myVote === 1
                          ? "bg-[#00E676]/20 text-[#00E676] border-[#00E676]/40"
                          : "bg-white/5 text-[#94A3B8] border-white/10 hover:text-[#F4F7FB]"
                      }`}
                    >
                      ▲
                    </button>
                    <span className={`text-sm font-bold ${p.score > 0 ? "text-[#00E676]" : p.score < 0 ? "text-[#FF5252]" : "text-[#C6D2E3]"}`}>
                      {p.score}
                    </span>
                    <button
                      onClick={() => vote(p, -1)}
                      title={t("comm2.vote_down")}
                      aria-label={t("comm2.vote_down")}
                      className={`w-7 h-7 rounded-md text-sm leading-none border ${
                        p.myVote === -1
                          ? "bg-[#FF5252]/20 text-[#FF5252] border-[#FF5252]/40"
                          : "bg-white/5 text-[#94A3B8] border-white/10 hover:text-[#F4F7FB]"
                      }`}
                    >
                      ▼
                    </button>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Avatar index={p.authorAvatar} size={28} />
                      <span className="font-semibold text-[#F4F7FB] text-sm">{p.authorName}</span>
                      {isMine && (
                        <span className="inline-block rounded-md bg-white/10 text-[#C6D2E3] px-1.5 py-0.5 text-[10px] font-medium">
                          {t("comm2.you")}
                        </span>
                      )}
                      {p.symbol && (
                        <span className="inline-block rounded-md border border-white/10 bg-white/5 text-[#F4F7FB] px-2 py-0.5 text-xs font-semibold">
                          {p.symbol}
                        </span>
                      )}
                      <span className="ms-auto text-xs text-[#64748B]">{timeStr(p.createdAt)}</span>
                    </div>

                    {p.kind === "CALL" && p.call && (
                      <div className="mt-2.5 rounded-lg border border-white/10 bg-[#0A0E1A] p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-block rounded-md px-2 py-0.5 text-xs font-bold ${
                              p.call.direction === "LONG" ? "bg-[#00E676]/15 text-[#00E676]" : "bg-[#FF5252]/15 text-[#FF5252]"
                            }`}
                          >
                            {p.call.direction === "LONG" ? t("comm2.long") : t("comm2.short")}
                          </span>
                          {statusChip(p.call.status, t)}
                          {p.call.rMultiple != null && (
                            <span className="text-xs text-[#94A3B8]">
                              {t("comm2.rr_label")} <span className="text-[#F4F7FB] font-semibold">1 : {fmt(p.call.rMultiple)}</span>
                            </span>
                          )}
                          {p.call.status !== "OPEN" && p.call.points != null && (
                            <span className={`ms-auto text-sm font-bold ${p.call.points >= 0 ? "text-[#00E676]" : "text-[#FF5252]"}`}>
                              {p.call.points > 0 ? `+${p.call.points}` : p.call.points}
                              {t("comm.pts_suffix")}
                            </span>
                          )}
                        </div>
                        <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                          <div className="rounded-md bg-white/[0.04] py-1.5">
                            <div className="text-[10px] text-[#64748B]">{t("comm2.entry")}</div>
                            <div className="text-sm font-semibold text-[#F4F7FB]">Rs {fmt(p.call.entry)}</div>
                          </div>
                          <div className="rounded-md bg-white/[0.04] py-1.5">
                            <div className="text-[10px] text-[#64748B]">{t("comm2.stop_loss")}</div>
                            <div className="text-sm font-semibold text-[#FF5252]">Rs {fmt(p.call.stopLoss)}</div>
                          </div>
                          <div className="rounded-md bg-white/[0.04] py-1.5">
                            <div className="text-[10px] text-[#64748B]">{t("comm2.take_profit")}</div>
                            <div className="text-sm font-semibold text-[#00E676]">Rs {fmt(p.call.takeProfit)}</div>
                          </div>
                        </div>
                        {p.call.status === "OPEN" && p.call.currentPrice != null && (
                          <p className="mt-2 text-xs text-[#94A3B8]">
                            {t("comm2.now_label")}: <span className="text-[#F4F7FB] font-semibold">Rs {fmt(p.call.currentPrice)}</span>
                            {" · "}TP {pct(p.call.distTpPct)}
                            {" · "}SL {pct(p.call.distSlPct)}
                          </p>
                        )}
                        {isMine && p.call.status === "OPEN" && (
                          <button
                            onClick={() => cancelCall(p.call!.id)}
                            disabled={cancelling === p.call.id}
                            className="mt-2 px-3 py-1.5 rounded-md text-xs font-semibold border border-white/15 bg-white/5 text-[#C6D2E3] hover:text-[#FF5252] hover:border-[#FF5252]/40 disabled:opacity-40"
                          >
                            {cancelling === p.call.id ? t("comm2.cancelling") : t("comm2.cancel_call")}
                          </button>
                        )}
                      </div>
                    )}

                    {p.body && (
                      <p className="mt-2 text-sm text-[#C6D2E3] leading-relaxed whitespace-pre-wrap">{p.body}</p>
                    )}

                    <button
                      onClick={() => toggleComments(p)}
                      className="mt-2.5 text-xs font-medium text-[#94A3B8] hover:text-[#F4F7FB]"
                    >
                      {comments !== undefined ? t("comm2.hide_comments") : `${t("comm2.comments")} (${p.commentCount})`}
                    </button>

                    {comments !== undefined && (
                      <div className="mt-2 border-t border-white/5 pt-2.5 space-y-2.5">
                        {comments.length === 0 && (
                          <p className="text-xs text-[#64748B]">{t("comm2.no_comments")}</p>
                        )}
                        {comments.map((c) => (
                          <div key={c.id} className="flex gap-2">
                            <Avatar index={c.authorAvatar} size={24} />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-baseline gap-2">
                                <span className="text-xs font-semibold text-[#F4F7FB]">{c.authorName}</span>
                                <span className="text-[10px] text-[#64748B]">{timeStr(c.createdAt)}</span>
                              </div>
                              <p className="text-sm text-[#C6D2E3] whitespace-pre-wrap">{c.body}</p>
                            </div>
                          </div>
                        ))}
                        <div className="flex gap-2 pt-1">
                          <input
                            value={commentDraft[p.id] ?? ""}
                            onChange={(ev) => setCommentDraft((m) => ({ ...m, [p.id]: ev.target.value }))}
                            onKeyDown={(ev) => { if (ev.key === "Enter") submitComment(p); }}
                            placeholder={t("comm2.comment_placeholder")}
                            maxLength={500}
                            className="min-w-0 flex-1 rounded-md bg-[#0A0E1A] border border-white/[0.12] text-[#F4F7FB] text-sm px-3 py-2 outline-none focus:border-[#00E676]/50"
                          />
                          <button
                            onClick={() => submitComment(p)}
                            disabled={!!commentBusy[p.id] || !(commentDraft[p.id] ?? "").trim()}
                            className="px-3 py-2 rounded-lg bg-white/10 text-[#F4F7FB] text-sm font-semibold hover:bg-white/15 disabled:opacity-40 shrink-0"
                          >
                            {commentBusy[p.id] ? t("comm2.comment_posting") : t("comm2.comment_post")}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Leaderboard */}
        <div className="card-fun p-4 h-fit">
          <div className="text-sm font-semibold text-[#F4F7FB] mb-1">{t("comm.leaderboard")}</div>
          <p className="text-xs text-[#64748B] mb-3">{t("comm2.leaderboard_note")}</p>
          {leaderboard.length === 0 && (
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icons3d/trophy.webp" alt="" className="h-11 w-11 shrink-0" />
              <p className="text-sm text-[#94A3B8]">{t("fun.community_lb_empty")}</p>
            </div>
          )}
          <ul className="space-y-2.5">
            {leaderboard.map((r, i) => (
              <li key={`${r.displayName}-${i}`} className="flex items-center gap-2 text-sm">
                <span className="w-6 text-[#64748B] font-mono text-xs">{i + 1}.</span>
                <Avatar index={r.avatarIndex} size={26} />
                <span className="font-medium text-[#F4F7FB] truncate">{r.displayName}</span>
                <span className="ms-auto text-right shrink-0">
                  <span className="text-[#F4F7FB] font-semibold">{r.points}</span>
                  <span className="text-[#64748B] text-xs">{t("comm.pts_suffix")}</span>
                  <span className="block text-[11px] text-[#64748B]">
                    {t("comm2.wins")} {r.callsHit} · {t("comm2.losses")} {Math.max(0, r.callsScored - r.callsHit)}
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
