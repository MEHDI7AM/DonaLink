/**
 * Transparent, rule-based donation ↔ need matching.
 *
 * Score (0–100) = category gate + quantity 20 + condition 15 + distance 15 + dates 10 + transport 10
 * (+30 base for the category match). Every rule that fires writes a plain-language reason, so a
 * volunteer can always see WHY something is recommended. No AI involved: Phase 3 can layer free-text
 * understanding on top of this without replacing it.
 */
import { CONDITION_INFO, FUNCTIONAL_INFO, offersTransport, conditionMeets, type Condition, type FunctionalStatus } from "./constants";
import { formatDateShort } from "./dates";
import { formatDistance } from "./geo";
import { compatibleSlots, hasDefinedAvailability, type DonorAvailability, type OrgRule } from "./scheduling";

export type MatchItem = {
  id: string;
  name: string;
  categoryId: string;
  categoryName: string;
  unit: string;
  qtyAvailable: number;
  condition: Condition;
  functionalStatus: FunctionalStatus;
};

export type MatchDonation = {
  items: MatchItem[];
  distanceKm: number | null;
  services: string[];
  availability: DonorAvailability;
};

export type MatchNeed = {
  id: string;
  title: string;
  categoryId: string;
  quantity: number;
  minCondition: Condition;
  radiusKm: number | null;
  deadline: string | null;
  transport: "none" | "preferred" | "required";
};

export type MatchContext = {
  needs: MatchNeed[];
  preferredCategoryIds: string[];
  defaultRadiusKm: number;
  canCollectThemselves: boolean;
  availabilityRules: OrgRule[];
  /** category id → [itself, parent, grandparent …] */
  ancestors: Map<string, string[]>;
  categoryNames: Map<string, string>;
  today: string;
};

export type MatchLevel = "excellent" | "good" | "partial";
export type MatchReason = { tone: "good" | "warn" | "bad"; text: string };
export type MatchResult = {
  level: MatchLevel;
  score: number;
  reasons: MatchReason[];
  needId: string | null;
  needTitle: string | null;
};

export const MATCH_LABEL: Record<MatchLevel, string> = {
  excellent: "Excellent match",
  good: "Good match",
  partial: "Partial match",
};

export const W = { category: 30, quantity: 20, condition: 15, distance: 15, dates: 10, transport: 10 } as const;

function inCategory(itemCategory: string, target: string, ancestors: Map<string, string[]>): boolean {
  if (itemCategory === target) return true;
  return (ancestors.get(itemCategory) ?? []).includes(target);
}

export function scoreAgainstNeed(donation: MatchDonation, need: MatchNeed, ctx: MatchContext): MatchResult | null {
  const candidates = donation.items.filter((i) => i.qtyAvailable > 0 && inCategory(i.categoryId, need.categoryId, ctx.ancestors));
  if (candidates.length === 0) return null; // hard gate: wrong category

  const reasons: MatchReason[] = [];
  let score = W.category;
  const catName = ctx.categoryNames.get(need.categoryId) ?? "your category";
  reasons.push({ tone: "good", text: `Matches your need "${need.title}" (${catName})` });

  // -- condition ------------------------------------------------------
  const acceptable = candidates.filter((i) => conditionMeets(i.condition, need.minCondition));
  const pool = acceptable.length > 0 ? acceptable : candidates;
  const rep = [...pool].sort((a, b) => b.qtyAvailable - a.qtyAvailable || CONDITION_INFO[a.condition].rank - CONDITION_INFO[b.condition].rank)[0];

  // -- quantity (sum compatible lots of the same donation) ---------------
  const qty = pool.reduce((n, i) => n + i.qtyAvailable, 0);
  const ratio = Math.min(1, qty / need.quantity);
  score += Math.round(W.quantity * ratio);
  if (qty >= need.quantity) {
    reasons.push({ tone: "good", text: `${qty} ${rep.unit} available — you need ${need.quantity}` });
  } else {
    reasons.push({ tone: "warn", text: `Only ${qty} ${rep.unit} available — you need ${need.quantity}` });
  }

  if (acceptable.length > 0) {
    const better = rep.condition === need.minCondition ? "" : " or better";
    reasons.push({
      tone: "good",
      text: `Condition “${CONDITION_INFO[rep.condition].label}” — you accept ${CONDITION_INFO[need.minCondition].label}${better}`,
    });
    let pts: number = W.condition;
    if (rep.functionalStatus === "not_functional" && !["needs_repair", "for_parts"].includes(need.minCondition)) {
      pts = Math.round(pts * 0.3);
      reasons.push({ tone: "bad", text: `Not functional (${FUNCTIONAL_INFO[rep.functionalStatus].label.toLowerCase()})` });
    } else if (rep.functionalStatus === "partially_functional") {
      pts = Math.round(pts * 0.7);
      reasons.push({ tone: "warn", text: "Only partially functional" });
    } else if (rep.functionalStatus === "fully_functional") {
      reasons.push({ tone: "good", text: "Fully functional" });
    }
    score += pts;
  } else {
    const gap = CONDITION_INFO[rep.condition].rank - CONDITION_INFO[need.minCondition].rank;
    if (gap === 1) score += Math.round(W.condition * 0.4);
    reasons.push({
      tone: gap === 1 ? "warn" : "bad",
      text: `Condition “${CONDITION_INFO[rep.condition].label}” is below your minimum (${CONDITION_INFO[need.minCondition].label})`,
    });
  }

  // -- distance -------------------------------------------------------
  const radius = need.radiusKm ?? ctx.defaultRadiusKm;
  const delivers = offersTransport(donation.services);
  if (donation.distanceKm === null) {
    score += Math.round(W.distance * 0.5);
    reasons.push({ tone: "warn", text: "Distance unknown — add your address to see it" });
  } else if (donation.distanceKm <= radius * 0.5) {
    score += W.distance;
    reasons.push({ tone: "good", text: `${formatDistance(donation.distanceKm)} away — inside your ${radius} km area` });
  } else if (donation.distanceKm <= radius) {
    score += Math.round(W.distance * 0.8);
    reasons.push({ tone: "good", text: `${formatDistance(donation.distanceKm)} away — within your ${radius} km area` });
  } else if (delivers) {
    score += Math.round(W.distance * 0.5);
    reasons.push({ tone: "warn", text: `${formatDistance(donation.distanceKm)} away (outside ${radius} km) but the donor can bring it` });
  } else {
    reasons.push({ tone: "bad", text: `${formatDistance(donation.distanceKm)} away — outside your ${radius} km area` });
  }

  // -- dates ----------------------------------------------------------
  const slots = compatibleSlots({
    ...donation.availability,
    recipientRules: ctx.availabilityRules,
    from: ctx.today,
    horizonDays: 60,
    until: need.deadline,
    max: 3,
  });
  if (slots.length > 0) {
    score += W.dates;
    const first = slots[0];
    reasons.push({ tone: "good", text: `You are both available on ${formatDateShort(first.date)}${slots.length > 1 ? ` (and other dates)` : ""}` });
  } else if (donation.availability.flexible && !hasDefinedAvailability(ctx.availabilityRules)) {
    score += Math.round(W.dates * 0.5);
    reasons.push({ tone: "warn", text: "Flexible donor — dates to be agreed" });
  } else {
    reasons.push({ tone: "bad", text: "No common availability in the next 60 days" });
  }

  // -- transport ---------------------------------------------------------
  if (need.transport === "required") {
    if (delivers) {
      score += W.transport;
      reasons.push({ tone: "good", text: "The donor offers transport, as you need" });
    } else {
      reasons.push({ tone: "bad", text: "You need transport but the donor only offers collection" });
    }
  } else if (need.transport === "preferred") {
    score += delivers ? W.transport : Math.round(W.transport * 0.4);
    reasons.push(delivers ? { tone: "good", text: "The donor offers transport" } : { tone: "warn", text: "No transport offered (you preferred it)" });
  } else if (ctx.canCollectThemselves || delivers) {
    score += W.transport;
    if (delivers) reasons.push({ tone: "good", text: "The donor offers transport" });
  } else {
    score += Math.round(W.transport * 0.5);
    reasons.push({ tone: "warn", text: "No transport offered and you cannot collect yourselves" });
  }

  // The level is capped by quantity: "excellent" means the donation covers the whole need
  // ("at least 15 chairs"); covering at least half is "good"; anything less is a partial match
  // no matter how well the other rules score.
  const hasBad = reasons.some((r) => r.tone === "bad");
  let level: MatchLevel = score >= 80 && !hasBad ? "excellent" : score >= 58 ? "good" : "partial";
  if (ratio < 1 && level === "excellent") level = "good";
  if (ratio < 0.5) level = "partial";
  return { level, score: Math.min(100, score), reasons, needId: need.id, needTitle: need.title };
}

/** Best match of a donation against all the recipient's active needs, falling back to preferred categories. */
export function matchDonation(donation: MatchDonation, ctx: MatchContext): MatchResult | null {
  let best: MatchResult | null = null;
  for (const need of ctx.needs) {
    const r = scoreAgainstNeed(donation, need, ctx);
    if (r && (!best || r.score > best.score)) best = r;
  }
  if (best) return best;

  const preferred = donation.items.find(
    (i) => i.qtyAvailable > 0 && ctx.preferredCategoryIds.some((c) => inCategory(i.categoryId, c, ctx.ancestors)),
  );
  if (preferred) {
    return {
      level: "partial",
      score: W.category,
      needId: null,
      needTitle: null,
      reasons: [{ tone: "good", text: `In a category you are interested in: ${preferred.categoryName}` }],
    };
  }
  return null;
}

/** Notify threshold: only strong matches interrupt people. */
export function worthNotifying(r: MatchResult | null): r is MatchResult {
  return !!r && r.needId !== null && (r.level === "excellent" || r.level === "good");
}
