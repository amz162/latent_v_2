// Task 158c — invite & rewards engine.
//
// The referral system existed (Referral rows + a code on every
// CommunityProfile) but was invisible and paid nothing. Now it pays:
//
//   7 invites  → 15 days of Pro (STANDARD) free    (milestone INVITES_7)
//   10 invites → a SEPARATE full month (30 days)  (milestone INVITES_10)
//                — the user's rule: the 10-invite reward is its own
//                month, on top of the 15 days (grants chain, so a user
//                who earns both gets 45 days in sequence).
//
// Grants chain: a new grant's expiry extends from the latest ACTIVE
// grant's expiry (or from now when no trial is running). The first
// grant of a chain snapshots the actor's current plan in prePlanKey;
// when the whole chain has expired, a BASIC actor who was bumped to
// STANDARD reverts to BASIC (expireTrials — run lazily on
// GET /api/invite and nightly by the feed daemon).
//
// Social follows (FB / Reddit / Instagram): per the user's rule, each
// follow FILLS one invite slot toward the milestones (max 3 fills — one
// per platform). Effective invites = real referrals + fills, and the
// milestones above judge the effective count.
import { db } from "@/lib/db";
import { audit } from "@/lib/latent/access-control";
import { ensureCommunityProfile } from "@/lib/latent/community-profile";

const DAY_MS = 24 * 60 * 60 * 1000;

export const INVITE_MILESTONES = [
  { key: "INVITES_7", at: 7, days: 15 },
  { key: "INVITES_10", at: 10, days: 30 },
] as const;

export const SOCIAL_PLATFORMS = [
  { key: "FB", milestone: "SOCIAL_FB", urlKey: "social.fb_url" },
  { key: "REDDIT", milestone: "SOCIAL_REDDIT", urlKey: "social.reddit_url" },
  { key: "INSTA", milestone: "SOCIAL_INSTA", urlKey: "social.insta_url" },
] as const;

export type SocialPlatformKey = (typeof SOCIAL_PLATFORMS)[number]["key"];

/**
 * Read a config value from the PlatformSetting KV store (the same store
 * the admin settings + pricing config use). valueJson may hold a JSON
 * string or a plain string — both are handled. Missing/malformed reads
 * as "" so features degrade to defaults instead of breaking.
 */
async function getConfigValue(key: string): Promise<string> {
  try {
    const row = await db.platformSetting.findUnique({ where: { key } });
    if (!row) return "";
    try {
      const parsed: unknown = JSON.parse(row.valueJson);
      return typeof parsed === "string" ? parsed : String(parsed ?? "");
    } catch {
      return row.valueJson;
    }
  } catch {
    return "";
  }
}

/** How many invite slots this actor's social follows fill (max 3). */
async function socialFilledCount(actorId: string): Promise<number> {
  const claims = await db.socialFollowClaim.count({ where: { actorId } });
  return Math.min(claims, SOCIAL_PLATFORMS.length);
}

function profileIdOf(actorId: string): string | null {
  return actorId.startsWith("profile:") ? actorId.slice("profile:".length) : null;
}

async function currentPlanKey(actorId: string): Promise<string | null> {
  const profileId = profileIdOf(actorId);
  if (!profileId) return null;
  const access = await db.profileAccess
    .findUnique({ where: { profileId } })
    .catch(() => null);
  return access?.planKey ?? null;
}

/** Bump a BASIC actor to STANDARD (Pro) for the trial; audit like plan-switch. */
async function applyTrialPlan(actorId: string, via: string): Promise<void> {
  const profileId = profileIdOf(actorId);
  if (!profileId) return; // local actors have no plan row — grant is recorded only
  const access = await db.profileAccess
    .findUnique({ where: { profileId } })
    .catch(() => null);
  if (!access || access.planKey !== "BASIC") return; // STANDARD/PREMIUM untouched
  await db.profileAccess.update({
    where: { profileId },
    data: { planKey: "STANDARD" },
  });
  await audit({
    actorType: "user",
    actorId: profileId,
    action: "user.plan_changed",
    targetType: "user",
    targetId: profileId,
    before: { planKey: "BASIC" },
    after: { planKey: "STANDARD", via },
  }).catch(() => {});
}

/**
 * Create a RewardGrant for (actorId, milestone) if not already granted.
 * Expiry chains from the latest active grant; a fresh chain snapshots
 * the actor's current plan into prePlanKey.
 */
export async function grantDays(actorId: string, milestone: string, days: number) {
  const existing = await db.rewardGrant.findUnique({
    where: { actorId_milestone: { actorId, milestone } },
  });
  if (existing) return existing;

  const now = new Date();
  const grants = await db.rewardGrant.findMany({
    where: { actorId },
    orderBy: { grantedAt: "asc" },
  });
  const activeExpiry = grants.reduce<Date | null>((acc, g) => {
    if (g.expiresAt > now && (!acc || g.expiresAt > acc)) return g.expiresAt;
    return acc;
  }, null);
  const base = activeExpiry ?? now;
  const expiresAt = new Date(base.getTime() + days * DAY_MS);
  const prePlanKey = activeExpiry ? null : await currentPlanKey(actorId);

  try {
    const grant = await db.rewardGrant.create({
      data: { actorId, milestone, days, grantedAt: now, expiresAt, prePlanKey },
    });
    await applyTrialPlan(actorId, `invite-reward:${milestone}`);
    return grant;
  } catch (e: any) {
    if (String(e?.code) === "P2002") {
      return db.rewardGrant.findUnique({
        where: { actorId_milestone: { actorId, milestone } },
      });
    }
    throw e;
  }
}

/**
 * Grant any invite milestones the actor has newly reached. The count
 * judged is EFFECTIVE invites: real referrals + social-follow fills
 * (each follow fills one slot, max 3 — the user's rule).
 */
export async function checkInviteMilestones(actorId: string): Promise<number> {
  const referrals = await db.referral.count({ where: { referrerActorId: actorId } });
  const effective = referrals + (await socialFilledCount(actorId));
  for (const m of INVITE_MILESTONES) {
    if (effective >= m.at) {
      await grantDays(actorId, m.key, m.days);
    }
  }
  return effective;
}

/**
 * If every grant has expired and the actor is on STANDARD only because
 * a trial chain (started from BASIC) bumped them, revert to the chain's
 * prePlanKey. Mirrors expire_trials() in scripts/task133_feed.py.
 */
export async function expireTrials(actorId: string): Promise<void> {
  const grants = await db.rewardGrant.findMany({
    where: { actorId },
    orderBy: { grantedAt: "desc" },
  });
  if (grants.length === 0) return;
  const now = new Date();
  if (grants.some((g) => g.expiresAt > now)) return; // a trial is still active
  const chainStart = grants.find((g) => g.prePlanKey != null);
  if (!chainStart?.prePlanKey) return;
  const profileId = profileIdOf(actorId);
  if (!profileId) return;
  const access = await db.profileAccess
    .findUnique({ where: { profileId } })
    .catch(() => null);
  if (!access || access.planKey !== "STANDARD" || chainStart.prePlanKey !== "BASIC") return;
  await db.profileAccess.update({
    where: { profileId },
    data: { planKey: chainStart.prePlanKey },
  });
  await audit({
    actorType: "user",
    actorId: profileId,
    action: "user.plan_changed",
    targetType: "user",
    targetId: profileId,
    before: { planKey: "STANDARD" },
    after: { planKey: chainStart.prePlanKey, via: "invite-trial-expired" },
  }).catch(() => {});
}

export async function getInviteStats(actorId: string) {
  const profile = await ensureCommunityProfile(actorId);
  const [invites, grants, claims] = await Promise.all([
    db.referral.count({ where: { referrerActorId: actorId } }),
    db.rewardGrant.findMany({ where: { actorId } }),
    db.socialFollowClaim.findMany({ where: { actorId } }),
  ]);
  const socialFilled = Math.min(claims.length, SOCIAL_PLATFORMS.length);
  const effectiveInvites = invites + socialFilled;
  const now = new Date();
  const grantedKeys = new Set(grants.map((g) => g.milestone));
  const activeExpiry = grants.reduce<Date | null>((acc, g) => {
    if (g.expiresAt > now && (!acc || g.expiresAt > acc)) return g.expiresAt;
    return acc;
  }, null);
  const claimedKeys = new Set(claims.map((c) => c.platform));
  const social = await Promise.all(
    SOCIAL_PLATFORMS.map(async (p) => ({
      platform: p.key,
      claimed: claimedKeys.has(p.key),
      url: await getConfigValue(p.urlKey),
      countsAsInvite: true,
    }))
  );
  return {
    code: profile.referralCode,
    link: `/?ref=${profile.referralCode}`,
    invites,
    socialFilled,
    effectiveInvites,
    milestones: INVITE_MILESTONES.map((m) => ({
      at: m.at,
      days: m.days,
      granted: grantedKeys.has(m.key),
    })),
    trial: activeExpiry
      ? { active: true, expiresAt: activeExpiry.toISOString() }
      : null,
    social,
  };
}

/**
 * Record a social-follow claim. Each claim fills one invite slot
 * (max 3), so a claim can be the one that crosses a milestone —
 * re-check milestones after recording it.
 */
export async function claimSocial(actorId: string, platform: SocialPlatformKey) {
  const def = SOCIAL_PLATFORMS.find((p) => p.key === platform);
  if (!def) throw new Error("invalid_platform");
  const existing = await db.socialFollowClaim.findUnique({
    where: { actorId_platform: { actorId, platform } },
  });
  if (!existing) {
    await db.socialFollowClaim
      .create({ data: { actorId, platform } })
      .catch(() => {}); // unique race — the claim stands either way
    await checkInviteMilestones(actorId);
  }
  return getInviteStats(actorId);
}
