/**
 * Date helpers. The whole platform works in French local time (Europe/Paris).
 * Calendar dates travel as 'YYYY-MM-DD' strings and clock times as 'HH:MM' —
 * never as JS Date objects — which removes timezone bugs from scheduling logic.
 */
export const TZ = "Europe/Paris";

const isoFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });

/** Today's date in Paris, 'YYYY-MM-DD'. */
export function todayISO(now: Date = new Date()): string {
  return isoFmt.format(now);
}

export function isISODate(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function toUTC(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

export function addDays(iso: string, n: number): string {
  const d = toUTC(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday */
export function weekdayOf(iso: string): number {
  return toUTC(iso).getUTCDay();
}

export function diffDays(a: string, b: string): number {
  return Math.round((toUTC(b).getTime() - toUTC(a).getTime()) / 86_400_000);
}

export function endOfWeek(iso: string): string {
  const wd = weekdayOf(iso); // Sunday ends the week (French calendar)
  return addDays(iso, wd === 0 ? 0 : 7 - wd);
}

export function endOfMonth(iso: string): string {
  const d = toUTC(iso);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
}

/** 'HH:MM' or 'HH:MM:SS' → minutes since midnight */
export function timeToMin(t: string): number {
  const [h, m] = t.split(":");
  return Number.parseInt(h, 10) * 60 + Number.parseInt(m, 10);
}

export function minToTime(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function hhmm(t: string | null | undefined): string {
  return t ? t.slice(0, 5) : "";
}

const dateFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" });
const dateShortFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
const dateNoWeekdayFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });

export function formatDate(iso: string | null | undefined): string {
  return iso ? dateFmt.format(toUTC(iso)) : "";
}
export function formatDateShort(iso: string | null | undefined): string {
  return iso ? dateShortFmt.format(toUTC(iso)) : "";
}
export function formatDateLong(iso: string | null | undefined): string {
  return iso ? dateNoWeekdayFmt.format(toUTC(iso)) : "";
}

export function formatTimeRange(start: string, end: string): string {
  return `${hhmm(start)}–${hhmm(end)}`;
}

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
export function timeAgo(date: Date | string, now: Date = new Date()): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const sec = Math.round((d.getTime() - now.getTime()) / 1000);
  const abs = Math.abs(sec);
  if (abs < 60) return "just now";
  if (abs < 3600) return rtf.format(Math.round(sec / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.round(sec / 3600), "hour");
  if (abs < 86_400 * 30) return rtf.format(Math.round(sec / 86_400), "day");
  return dateNoWeekdayFmt.format(d);
}

export function formatDateTime(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}
