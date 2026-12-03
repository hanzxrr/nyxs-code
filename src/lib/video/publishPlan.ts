import type { PublishPackage, PublishSlot } from "./publishApi";

// The publishing calendar: turning "10:00 in Madrid on the 5th" into a moment, and laying videos
// out at one hour a day, then every few days.

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DAY_MS = 86_400_000;

export function isTimeZone(zone: string): boolean {
  if (!zone) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** What a clock in `zone` shows at `utcMs`, as if it were UTC. */
function wallClock(utcMs: number, zone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(utcMs);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
}

/** Why a slot can't be read, in English for the agent; null when it can. */
export function slotProblem(slot: PublishSlot): string | null {
  if (!isDate(slot.date)) return `"${slot.date}" isn't a date: write it as YYYY-MM-DD.`;
  if (!TIME.test(slot.time)) return `"${slot.time}" isn't a time: write it as HH:MM, 24 hours.`;
  if (!isTimeZone(slot.timeZone)) return `"${slot.timeZone}" isn't a time zone: use a name like "Europe/Madrid".`;
  return null;
}

/**
 * The slot's moment in UTC (`2026-12-05T09:00:00Z`), or null when it can't be read. An hour that
 * the clocks skip in spring becomes the hour after it; one they repeat in autumn, its first time.
 */
export function slotToUtc(slot: PublishSlot | null): string | null {
  if (!slot || slotProblem(slot)) return null;
  const wall = Date.parse(`${slot.date}T${slot.time}:00Z`);
  const matches: number[] = [];
  // The zone's offset a day before and after covers both sides of a change of clocks.
  for (const near of [wall - DAY_MS, wall + DAY_MS]) {
    const at = wall - (wallClock(near, slot.timeZone) - near);
    if (wallClock(at, slot.timeZone) === wall) matches.push(at);
  }
  const before = wall - DAY_MS;
  const at = matches.length ? Math.min(...matches) : wall - (wallClock(before, slot.timeZone) - before);
  return new Date(at).toISOString().replace(".000Z", "Z");
}

function isDate(date: string): boolean {
  const at = DATE.test(date) ? Date.parse(`${date}T00:00:00Z`) : NaN;
  return !Number.isNaN(at) && new Date(at).toISOString().startsWith(date);
}

/** The date some days later, counted on the calendar: clocks changing in between don't matter. */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Today in a time zone. */
export const todayIn = (zone: string, now = Date.now()) => new Date(wallClock(now, zone)).toISOString().slice(0, 10);

export interface PlanOptions {
  startDate: string;
  time: string;
  timeZone: string;
  /** How many go out on consecutive days. */
  dailyCount: number;
  /** Days between the rest. */
  thenEveryDays: number;
}

/** The dates of the channel's plan: one a day for `dailyCount` days, then one every few. */
export function planSlots(count: number, o: PlanOptions): PublishSlot[] {
  return Array.from({ length: count }, (_, i) => {
    const days = i < o.dailyCount ? i : Math.max(0, o.dailyCount - 1) + (i - Math.max(0, o.dailyCount - 1)) * o.thenEveryDays;
    return { date: addDays(o.startDate, days), time: o.time, timeZone: o.timeZone };
  });
}

/** The packages with a date, earliest first; those without one after, oldest first. */
export function inCalendarOrder(packages: PublishPackage[]): PublishPackage[] {
  const when = (p: PublishPackage) => (p.visibility === "scheduled" ? slotToUtc(p.publishAt) : null);
  return [...packages].sort((a, b) => {
    const [x, y] = [when(a), when(b)];
    if (x && y) return x < y ? -1 : x > y ? 1 : 0;
    if (x || y) return x ? -1 : 1;
    return a.createdAt - b.createdAt;
  });
}

/** Another package that would go out at the same moment, if any. */
export function slotTakenBy(packages: PublishPackage[], id: string, slot: PublishSlot): PublishPackage | undefined {
  const at = slotToUtc(slot);
  return at ? packages.find((p) => p.id !== id && p.visibility === "scheduled" && slotToUtc(p.publishAt) === at) : undefined;
}
