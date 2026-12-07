// ============================================================
// Report period (used by PESO's reports): whole days in Philippine time.
// Timestamps are compared as UNIX seconds, so the counts are the same whatever the MySQL server's time zone is.
// ============================================================

const PH_OFFSET = '+08:00';
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAYS = 366;

/** 'YYYY-MM-DD' that is a real calendar date, or null. */
function parseDay(value) {
  const s = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const ms = Date.parse(`${s}T00:00:00${PH_OFFSET}`);
  if (Number.isNaN(ms)) return null;
  // Date.parse rolls 2026-02-30 over to March: check it is the same day.
  const back = new Date(ms + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return back === s ? { s, ms } : null;
}

/**
 * Checks the period. Returns { from, to, days, startSec, endSec } (endSec = start of the day after `to`,
 * exclusive) or { error }.
 */
function readPeriod(fromValue, toValue) {
  const from = parseDay(fromValue);
  const to = parseDay(toValue);
  if (!from || !to) return { error: 'Choose a start date and an end date (YYYY-MM-DD).' };
  if (to.ms < from.ms) return { error: 'The end date is before the start date.' };
  const days = Math.round((to.ms - from.ms) / DAY_MS) + 1;
  if (days > MAX_DAYS) return { error: `The period can be at most ${MAX_DAYS} days.` };
  return { from: from.s, to: to.s, days, startSec: from.ms / 1000, endSec: (to.ms + DAY_MS) / 1000 };
}

/** "December 1-31, 2026", "November 28 - December 3, 2026", "December 31, 2025 - January 6, 2026". */
function periodLabel(from, to) {
  const f = new Date(`${from}T00:00:00Z`);
  const t = new Date(`${to}T00:00:00Z`);
  const month = (d) => d.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });
  const day = (d) => d.getUTCDate();
  const year = (d) => d.getUTCFullYear();
  if (from === to) return `${month(f)} ${day(f)}, ${year(f)}`;
  if (year(f) !== year(t)) return `${month(f)} ${day(f)}, ${year(f)} - ${month(t)} ${day(t)}, ${year(t)}`;
  if (month(f) !== month(t)) return `${month(f)} ${day(f)} - ${month(t)} ${day(t)}, ${year(t)}`;
  return `${month(f)} ${day(f)}-${day(t)}, ${year(t)}`;
}

module.exports = { readPeriod, periodLabel, parseDay, MAX_DAYS };
