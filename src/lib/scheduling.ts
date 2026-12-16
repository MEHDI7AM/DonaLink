/**
 * Collection scheduling: find the dates and time slots at which BOTH the donor
 * and the recipient are available. Pure functions — no I/O — so they are cheap to test.
 *
 * Donor side  : one or more "windows" (date range + optional weekdays + optional time range)
 *               or simply "flexible".
 * Recipient   : recurring weekly slots ("available") and blocked periods ("unavailable").
 */
import { addDays, diffDays, formatDateShort, hhmm, minToTime, timeToMin, weekdayOf } from "./dates";
import { WEEKDAYS } from "./constants";

export type Window = {
  dateStart: string;
  dateEnd: string;
  weekdays: number[] | null;
  timeStart: string | null;
  timeEnd: string | null;
};

export type OrgRule = {
  kind: "available" | "unavailable";
  dateStart: string | null;
  dateEnd: string | null;
  weekdays: number[] | null;
  timeStart: string | null;
  timeEnd: string | null;
};

export type Slot = { date: string; start: string; end: string };
type Interval = [number, number]; // minutes since midnight, [start, end)

/** Used when a party gave no time of day: a sensible working day. */
export const DEFAULT_START = 9 * 60;
export const DEFAULT_END = 17 * 60;
const FULL_DEFAULT: Interval = [DEFAULT_START, DEFAULT_END];

function normalize(intervals: Interval[]): Interval[] {
  const sorted = intervals.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out: Interval[] = [];
  for (const iv of sorted) {
    const last = out[out.length - 1];
    if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
    else out.push([iv[0], iv[1]]);
  }
  return out;
}

export function intersect(a: Interval[], b: Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const x of a) {
    for (const y of b) {
      const s = Math.max(x[0], y[0]);
      const e = Math.min(x[1], y[1]);
      if (e > s) out.push([s, e]);
    }
  }
  return normalize(out);
}

export function subtract(a: Interval[], b: Interval[]): Interval[] {
  let result = normalize(a);
  for (const cut of normalize(b)) {
    const next: Interval[] = [];
    for (const iv of result) {
      if (cut[1] <= iv[0] || cut[0] >= iv[1]) {
        next.push(iv);
        continue;
      }
      if (cut[0] > iv[0]) next.push([iv[0], cut[0]]);
      if (cut[1] < iv[1]) next.push([cut[1], iv[1]]);
    }
    result = next;
  }
  return result;
}

function weekdayOk(weekdays: number[] | null, date: string): boolean {
  return !weekdays || weekdays.length === 0 || weekdays.includes(weekdayOf(date));
}

function timeInterval(start: string | null, end: string | null): Interval {
  return start && end ? [timeToMin(start), timeToMin(end)] : FULL_DEFAULT;
}

export type DonorAvailability = {
  windows: Window[];
  flexible: boolean;
  availableFrom: string | null;
  deadline: string | null;
};

/** Donor free intervals on a given date. */
export function donorIntervals(date: string, d: DonorAvailability): Interval[] {
  if (d.availableFrom && date < d.availableFrom) return [];
  if (d.deadline && date > d.deadline) return [];
  if (d.windows.length === 0) {
    // flexible (or unspecified): a normal working week
    const wd = weekdayOf(date);
    return wd >= 1 && wd <= 5 ? [FULL_DEFAULT] : [];
  }
  const parts: Interval[] = [];
  for (const w of d.windows) {
    if (date >= w.dateStart && date <= w.dateEnd && weekdayOk(w.weekdays, date)) {
      parts.push(timeInterval(w.timeStart, w.timeEnd));
    }
  }
  return normalize(parts);
}

/** Recipient free intervals on a given date. */
export function recipientIntervals(date: string, rules: OrgRule[]): Interval[] {
  const availableRules = rules.filter((r) => r.kind === "available");
  let free: Interval[];
  if (availableRules.length === 0) {
    const wd = weekdayOf(date);
    free = wd >= 1 && wd <= 5 ? [FULL_DEFAULT] : [];
  } else {
    const parts: Interval[] = [];
    for (const r of availableRules) {
      const inRange = !r.dateStart || !r.dateEnd || (date >= r.dateStart && date <= r.dateEnd);
      if (inRange && weekdayOk(r.weekdays, date)) parts.push(timeInterval(r.timeStart, r.timeEnd));
    }
    free = normalize(parts);
  }
  const blocked: Interval[] = [];
  for (const r of rules) {
    if (r.kind !== "unavailable" || !r.dateStart || !r.dateEnd) continue;
    if (date >= r.dateStart && date <= r.dateEnd && weekdayOk(r.weekdays, date)) {
      blocked.push(r.timeStart && r.timeEnd ? [timeToMin(r.timeStart), timeToMin(r.timeEnd)] : [0, 24 * 60]);
    }
  }
  return subtract(free, blocked);
}

export function hasDefinedAvailability(rules: OrgRule[]): boolean {
  return rules.some((r) => r.kind === "available");
}

export type SlotSearch = DonorAvailability & {
  recipientRules: OrgRule[];
  from: string; // first day to consider (usually today)
  horizonDays?: number; // how far ahead to look
  minMinutes?: number; // ignore overlaps shorter than this
  until?: string | null; // e.g. the recipient's own deadline
  max?: number;
};

export function compatibleSlots(s: SlotSearch): Slot[] {
  const horizon = s.horizonDays ?? 60;
  const minMin = s.minMinutes ?? 60;
  const max = s.max ?? 50;
  const out: Slot[] = [];
  for (let i = 0; i <= horizon && out.length < max; i++) {
    const date = addDays(s.from, i);
    if (s.until && date > s.until) break;
    if (s.deadline && date > s.deadline) break;
    const donor = donorIntervals(date, s);
    if (donor.length === 0) continue;
    const both = intersect(donor, recipientIntervals(date, s.recipientRules));
    for (const [a, b] of both) {
      if (b - a >= minMin) out.push({ date, start: minToTime(a), end: minToTime(b) });
    }
  }
  return out;
}

/** Does a proposed appointment fall inside the donor's offered availability? (soft check — warns, never blocks) */
export function fitsDonor(slot: Slot, d: DonorAvailability): boolean {
  const iv = donorIntervals(slot.date, d);
  const wanted: Interval = [timeToMin(slot.start), timeToMin(slot.end)];
  return intersect(iv, [wanted]).some(([a, b]) => b - a >= wanted[1] - wanted[0]);
}

export function fitsRecipient(slot: Slot, rules: OrgRule[]): boolean {
  const iv = recipientIntervals(slot.date, rules);
  const wanted: Interval = [timeToMin(slot.start), timeToMin(slot.end)];
  return intersect(iv, [wanted]).some(([a, b]) => b - a >= wanted[1] - wanted[0]);
}

// ----------------------------------------------------------------- display

const WD_SHORT = new Map<number, string>(WEEKDAYS.map((w) => [w.value, w.short]));

/** "Mon–Fri", "Mon, Wed, Sat", "Every day" */
export function describeWeekdays(weekdays: number[] | null): string {
  if (!weekdays || weekdays.length === 0 || weekdays.length === 7) return "Every day";
  const order = [1, 2, 3, 4, 5, 6, 0];
  const set = new Set(weekdays);
  const sorted = order.filter((d) => set.has(d));
  if (sorted.join() === "1,2,3,4,5") return "Mon–Fri";
  if (sorted.join() === "1,2,3,4,5,6") return "Mon–Sat";
  if (sorted.join() === "6,0") return "Weekends";
  return sorted.map((d) => WD_SHORT.get(d)).join(", ");
}

export function describeWindow(w: Window): string {
  const parts: string[] = [];
  if (w.dateStart === w.dateEnd) parts.push(formatDateShort(w.dateStart));
  else parts.push(`${formatDateShort(w.dateStart)} → ${formatDateShort(w.dateEnd)}`);
  if (w.weekdays && w.weekdays.length > 0 && w.weekdays.length < 7) parts.push(describeWeekdays(w.weekdays));
  if (w.timeStart && w.timeEnd) parts.push(`${hhmm(w.timeStart)}–${hhmm(w.timeEnd)}`);
  return parts.join(" · ");
}

export function describeRule(r: OrgRule): string {
  const parts: string[] = [];
  if (r.dateStart && r.dateEnd) {
    parts.push(r.dateStart === r.dateEnd ? formatDateShort(r.dateStart) : `${formatDateShort(r.dateStart)} → ${formatDateShort(r.dateEnd)}`);
  }
  if (r.kind === "available" || r.weekdays) parts.push(describeWeekdays(r.weekdays));
  if (r.timeStart && r.timeEnd) parts.push(`${hhmm(r.timeStart)}–${hhmm(r.timeEnd)}`);
  return parts.join(" · ");
}

/** Earliest date a donation can be collected (for the "earliest availability" sort). */
export function earliestDate(d: DonorAvailability, today: string): string | null {
  const starts = d.windows.map((w) => (w.dateEnd < today ? null : w.dateStart < today ? today : w.dateStart)).filter(Boolean) as string[];
  const base = starts.length ? starts.sort()[0] : today;
  const from = d.availableFrom && d.availableFrom > base ? d.availableFrom : base;
  if (d.deadline && from > d.deadline) return null;
  return from;
}

export function daysUntil(date: string, today: string): number {
  return diffDays(today, date);
}
