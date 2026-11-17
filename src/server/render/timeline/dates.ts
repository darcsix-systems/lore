/**
 * Calendar arithmetic for timelines. A date is a whole number of days since 1970-01-01 (UTC), so nothing here
 * depends on the machine's time zone or locale.
 */

export type Unit = 'day' | 'week' | 'month' | 'quarter' | 'year';
/** Finest first. */
export const UNITS: readonly Unit[] = ['day', 'week', 'month', 'quarter', 'year'];

const MS = 86_400_000;
const MIN_YEAR = 1900;
const MAX_YEAR = 2200;

export const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const toDay = (y: number, m: number, d: number) => Math.round(Date.UTC(y, m - 1, d) / MS);
export function fromDay(n: number) {
  const t = new Date(n * MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** 0 is Sunday. 1970-01-01 was a Thursday. */
const dow = (day: number) => (((day + 4) % 7) + 7) % 7;

export function addMonths(day: number, n: number): number {
  const { y, m, d } = fromDay(day);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12), nm = (total % 12 + 12) % 12 + 1;
  return toDay(ny, nm, Math.min(d, daysIn(ny, nm)));
}

/** Today's date on this computer's calendar, which is the one the person reads. (Days themselves are plain calendar days.) */
export const todayDay = () => { const d = new Date(); return toDay(d.getFullYear(), d.getMonth() + 1, d.getDate()); };

/**
 * Reads a date. `2026-03-14` is a day, `2026-03` a month, `2026-Q2` a quarter and `2026` a year. A date that
 * names a period means its first day when it starts something and the day after its last when it ends something,
 * so `end: 2026-09` is the end of September.
 */
export function parseDate(text: string, edge: 'start' | 'end'): number | null {
  const s = text.trim();
  let m: RegExpExecArray | null;
  const year = (y: number) => y >= MIN_YEAR && y <= MAX_YEAR;
  if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) {
    const y = +m[1]!, mo = +m[2]!, d = +m[3]!;
    if (!year(y) || mo < 1 || mo > 12 || d < 1 || d > daysIn(y, mo)) return null;
    return toDay(y, mo, d);
  }
  if ((m = /^(\d{4})-(\d{2})$/.exec(s))) {
    const y = +m[1]!, mo = +m[2]!;
    if (!year(y) || mo < 1 || mo > 12) return null;
    const first = toDay(y, mo, 1);
    return edge === 'start' ? first : addMonths(first, 1);
  }
  if ((m = /^(\d{4})-?Q([1-4])$/i.exec(s))) {
    const y = +m[1]!;
    if (!year(y)) return null;
    const first = toDay(y, (+m[2]! - 1) * 3 + 1, 1);
    return edge === 'start' ? first : addMonths(first, 3);
  }
  if ((m = /^(\d{4})$/.exec(s))) {
    const y = +m[1]!;
    if (!year(y)) return null;
    return edge === 'start' ? toDay(y, 1, 1) : toDay(y + 1, 1, 1);
  }
  return null;
}

/** A length of time: `10d`, `3w`, `6m` or `2y`. Months and years are calendar months. */
export interface Duration { n: number; unit: 'd' | 'w' | 'm' | 'y' }

export function parseDuration(text: string): Duration | null {
  const m = /^(\d{1,4})\s*([dwmy])$/i.exec(text.trim());
  return m ? { n: +m[1]!, unit: m[2]!.toLowerCase() as Duration['unit'] } : null;
}

export function shift(day: number, dur: Duration, dir: 1 | -1): number {
  switch (dur.unit) {
    case 'd': return day + dir * dur.n;
    case 'w': return day + dir * dur.n * 7;
    case 'm': return addMonths(day, dir * dur.n);
    default: return addMonths(day, dir * dur.n * 12);
  }
}

/**
 * A margin of error: `2w` is plus or minus two weeks; `-1w/+3w` (or `1w/3w`) is up to one week early and up to
 * three weeks late. Signs are optional, and `±` and `+-` are accepted.
 */
export function parseMargin(text: string): { early: Duration; late: Duration } | null {
  const one = (t: string) => parseDuration(t.trim().replace(/^(?:±|\+-|[+-])\s*/, ''));
  const parts = text.split('/');
  if (parts.length === 1) { const d = one(parts[0]!); return d && { early: d, late: d }; }
  if (parts.length === 2) { const a = one(parts[0]!), b = one(parts[1]!); return a && b && { early: a, late: b }; }
  return null;
}

export function dateLabel(day: number): string {
  const { y, m, d } = fromDay(day);
  return `${d} ${MONTHS_SHORT[m - 1]} ${y}`;
}

// ---- axis periods ------------------------------------------------------------------------------------------

/** The first day of the period (day, week, month, quarter or year) that holds `day`. `weekStart` is 1 for Monday, 0 for Sunday. */
export function floorTo(day: number, unit: Unit, weekStart: 0 | 1): number {
  const { y, m } = fromDay(day);
  switch (unit) {
    case 'day': return day;
    case 'week': return day - (weekStart === 1 ? (dow(day) + 6) % 7 : dow(day));
    case 'month': return toDay(y, m, 1);
    case 'quarter': return toDay(y, Math.floor((m - 1) / 3) * 3 + 1, 1);
    default: return toDay(y, 1, 1);
  }
}

/** The first day of the next period. `start` must already be the start of a period. */
export function nextPeriod(start: number, unit: Unit): number {
  switch (unit) {
    case 'day': return start + 1;
    case 'week': return start + 7;
    case 'month': return addMonths(start, 1);
    case 'quarter': return addMonths(start, 3);
    default: return addMonths(start, 12);
  }
}

/** The first period boundary at or after `day`. */
export function ceilTo(day: number, unit: Unit, weekStart: 0 | 1): number {
  const f = floorTo(day, unit, weekStart);
  return f === day ? day : nextPeriod(f, unit);
}

/** Average length in days, for choosing a unit. */
export const AVG_DAYS: Record<Unit, number> = { day: 1, week: 7, month: 30.44, quarter: 91.31, year: 365.25 };

export type LabelFormat = 'short' | 'long' | 'numeric';

/** ISO 8601 week number: week 1 is the week with the year's first Thursday. A Sunday start counts the week that begins the next day. */
export function isoWeek(weekStartDay: number, weekStart: 0 | 1): number {
  const monday = weekStart === 1 ? weekStartDay : weekStartDay + 1;
  const thursday = monday + 3;
  const jan1 = toDay(fromDay(thursday).y, 1, 1);
  return Math.floor((thursday - jan1) / 7) + 1;
}

/** Candidate labels for a period, longest first, so the axis can use the longest one that fits. */
export function periodLabels(start: number, unit: Unit, format: LabelFormat, weekStart: 0 | 1): string[] {
  const { y, m, d } = fromDay(start);
  let long: string, short: string, numeric: string;
  switch (unit) {
    case 'day': long = short = numeric = String(d); break;
    case 'week': { const w = isoWeek(start, weekStart); long = `Week ${w}`; short = `W${w}`; numeric = String(w); break; }
    case 'month': long = MONTHS_LONG[m - 1]!; short = MONTHS_SHORT[m - 1]!; numeric = String(m).padStart(2, '0'); break;
    case 'quarter': { const q = Math.floor((m - 1) / 3) + 1; long = `Q${q} ${y}`; short = `Q${q}`; numeric = String(q); break; }
    default: long = short = numeric = String(y);
  }
  const order = { long: [long, short, numeric], short: [short, numeric], numeric: [numeric] }[format];
  return [...new Set(order)];
}
