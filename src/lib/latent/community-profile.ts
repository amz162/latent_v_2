// Task 157 — community identity, auto-allotted.
//
// The app collects no account names by design, so the community NEVER asks
// the visitor for a username. On first need the server invents one:
// a display name from the word lists below ("Karachi Falcon", "Tez Bull",
// … — a number is appended on collision), one of 10 avatars chosen at
// random (avatarIndex 0–9, rendered client-side), a lowercase slug as the
// legacy `handle`, and a random referral code. All community routes go
// through ensureCommunityProfile() so every actor always has an identity.
import { db } from "@/lib/db";
import { levelFor } from "@/lib/latent/actor-client";

const FIRST = [
  "Karachi", "Lahore", "Tez", "Golden", "Silent",
  "Northern", "Rapid", "Patient", "Bold", "Calm",
];
const SECOND = [
  "Falcon", "Bull", "Wolf", "Tiger", "Eagle",
  "Lion", "Hawk", "Panther", "Bear", "Fox",
];
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

function randomCode(): string {
  let s = "";
  for (let i = 0; i < 8; i++) {
    s += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return s;
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 20) || "trader";
}

export type CommunityProfileRow = {
  actorId: string;
  handle: string;
  referralCode: string;
  displayName: string;
  avatarIndex: number;
  points: number;
  callsTotal: number;
  callsScored: number;
  callsHit: number;
  createdAt: Date;
};

/** Contract profile shape used by the community API responses. */
export function shapeProfile(p: CommunityProfileRow) {
  return {
    actorId: p.actorId,
    handle: p.handle,
    displayName: p.displayName,
    avatarIndex: p.avatarIndex,
    points: p.points,
    level: levelFor(p.points),
    callsTotal: p.callsTotal,
    callsScored: p.callsScored,
    callsHit: p.callsHit,
    referralCode: p.referralCode,
  };
}

/**
 * Return the actor's CommunityProfile, creating it (with an auto-allotted
 * display name + random avatar) when it does not exist yet.
 */
export async function ensureCommunityProfile(actorId: string): Promise<CommunityProfileRow> {
  const existing = await db.communityProfile.findUnique({ where: { actorId } });
  if (existing) {
    // Rows created before Task 157 (none expected — the table was wiped of
    // test data) could have an empty displayName; backfill once.
    if (!existing.displayName) {
      const name = await uniqueDisplayName();
      const updated = await db.communityProfile.update({
        where: { actorId },
        data: { displayName: name },
      });
      return updated;
    }
    return existing;
  }

  for (let attempt = 0; attempt < 8; attempt++) {
    const displayName = await uniqueDisplayName();
    const handle = await uniqueHandle(slugify(displayName));
    try {
      return await db.communityProfile.create({
        data: {
          actorId,
          handle,
          referralCode: randomCode(),
          displayName,
          avatarIndex: Math.floor(Math.random() * 10),
        },
      });
    } catch (e: any) {
      // Unique race on handle / referralCode — retry with fresh values.
      if (String(e?.code) === "P2002") continue;
      throw e;
    }
  }
  // Extremely unlikely fallback: suffix with random digits until it lands.
  const displayName = `${pick(FIRST)} ${pick(SECOND)} ${Math.floor(1000 + Math.random() * 9000)}`;
  return db.communityProfile.create({
    data: {
      actorId,
      handle: `${slugify(displayName)}${Math.floor(Math.random() * 100000)}`.slice(0, 20),
      referralCode: randomCode(),
      displayName,
      avatarIndex: Math.floor(Math.random() * 10),
    },
  });
}

function pick(list: string[]): string {
  return list[Math.floor(Math.random() * list.length)];
}

async function uniqueDisplayName(): Promise<string> {
  const base = `${pick(FIRST)} ${pick(SECOND)}`;
  const clash = await db.communityProfile.findFirst({ where: { displayName: base } });
  if (!clash) return base;
  for (let n = 2; n < 100; n++) {
    const candidate = `${base} ${n}`;
    const hit = await db.communityProfile.findFirst({ where: { displayName: candidate } });
    if (!hit) return candidate;
  }
  return `${base} ${Math.floor(1000 + Math.random() * 9000)}`;
}

async function uniqueHandle(slug: string): Promise<string> {
  const clash = await db.communityProfile.findUnique({ where: { handle: slug } });
  if (!clash) return slug;
  for (let n = 2; n < 100; n++) {
    const candidate = `${slug.slice(0, 17)}${n}`;
    const hit = await db.communityProfile.findUnique({ where: { handle: candidate } });
    if (!hit) return candidate;
  }
  return `${slug.slice(0, 14)}${Math.floor(1000 + Math.random() * 9000)}`;
}
