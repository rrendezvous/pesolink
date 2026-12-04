// ============================================================
// PESO report (temporary format): DOLE SPRS "Public Employment Services through PESO" section
// Counting rules: docs/REPORTS_COUNTING_RULES.md. Read-only: every query here is a SELECT.
// Period: whole days in Philippine time. Timestamps are compared as UNIX seconds, so the period counts are the same
// whatever the MySQL server's time zone is. The two "as of today" snapshots (active employers, active job posts) use
// the same rule as the Admin Home (the server's CURDATE()), so the two screens always agree; on a UTC server "today"
// starts at 8:00 AM Philippine time for the closing-date check.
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
 * Checks the period. Returns { from, to, startSec, endSec } (endSec = start of the day after `to`, exclusive)
 * or { error }.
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

/** "Now" in Philippine time, e.g. "December 4, 2026, 3:05 PM". */
function phNowLabel(now = new Date()) {
  return now.toLocaleString('en-US', {
    timeZone: 'Asia/Manila', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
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

const num = (v) => Number(v || 0);

/**
 * Builds the report numbers for a checked period (from readPeriod). `queryable` is the db pool or a connection.
 */
async function buildSprsReport(queryable, period) {
  const range = [period.startSec, period.endSec];

  // Job vacancies solicited: vacancies of job posts posted in the period (drafts left out; closed posts count).
  const [[vac]] = await queryable.query(
    `SELECT COALESCE(SUM(vacancies), 0) AS vacancies, COUNT(*) AS posts
     FROM job_posts
     WHERE status <> 'draft' AND UNIX_TIMESTAMP(posted_at) >= ? AND UNIX_TIMESTAMP(posted_at) < ?`,
    range
  );

  // Job applicants registered: job seeker accounts created in the period (deactivated accounts still count).
  const [[reg]] = await queryable.query(
    `SELECT COUNT(*) AS total, COALESCE(SUM(js.gender = 'female'), 0) AS female,
            COALESCE(SUM(js.gender IS NULL OR js.gender = ''), 0) AS sex_not_given
     FROM users u LEFT JOIN job_seekers js ON js.user_id = u.id
     WHERE u.role = 'job_seeker' AND UNIX_TIMESTAMP(u.created_at) >= ? AND UNIX_TIMESTAMP(u.created_at) < ?`,
    range
  );

  // Job applicants referred: people with a PESO-referred entry in the status history in the period.
  const [[ref]] = await queryable.query(
    `SELECT COUNT(DISTINCT ja.job_seeker_id) AS total,
            COUNT(DISTINCT CASE WHEN js.gender = 'female' THEN ja.job_seeker_id END) AS female,
            COUNT(*) AS entries
     FROM application_status_history ash
     JOIN job_applications ja ON ja.id = ash.application_id
     JOIN job_seekers js ON js.id = ja.job_seeker_id
     WHERE ash.status_type = 'referral' AND ash.new_status = 'peso_referred'
       AND UNIX_TIMESTAMP(ash.changed_at) >= ? AND UNIX_TIMESTAMP(ash.changed_at) < ?`,
    range
  );

  // Job applicants placed: people with an application that is still Hired and whose latest Hired change is in the period.
  const [[placed]] = await queryable.query(
    `SELECT COUNT(DISTINCT h.job_seeker_id) AS total,
            COUNT(DISTINCT CASE WHEN h.gender = 'female' THEN h.job_seeker_id END) AS female,
            COUNT(*) AS applications
     FROM (
       SELECT ja.id, ja.job_seeker_id, js.gender, MAX(UNIX_TIMESTAMP(ash.changed_at)) AS hired_at
       FROM job_applications ja
       JOIN job_seekers js ON js.id = ja.job_seeker_id
       JOIN application_status_history ash
         ON ash.application_id = ja.id AND ash.status_type = 'application' AND ash.new_status = 'hired'
       WHERE ja.application_status = 'hired'
       GROUP BY ja.id, ja.job_seeker_id, js.gender
     ) h
     WHERE h.hired_at >= ? AND h.hired_at < ?`,
    range
  );

  // PESO-Link activity
  const [[verified]] = await queryable.query(
    `SELECT COUNT(*) AS total FROM job_seekers
     WHERE nsrp_status = 'verified' AND UNIX_TIMESTAMP(nsrp_reviewed_at) >= ? AND UNIX_TIMESTAMP(nsrp_reviewed_at) < ?`,
    range
  );
  const [[scans]] = await queryable.query(
    `SELECT COUNT(*) AS pages, COALESCE(SUM(ocr_confirmed = TRUE), 0) AS confirmed
     FROM uploaded_nsrp_forms WHERE UNIX_TIMESTAMP(uploaded_at) >= ? AND UNIX_TIMESTAMP(uploaded_at) < ?`,
    range
  );
  // Snapshots (as of the day the report is made), same rules as the Admin Home.
  const [[employers]] = await queryable.query(
    `SELECT COUNT(*) AS total FROM employers e JOIN users u ON u.id = e.user_id
     WHERE e.approval_status = 'approved' AND u.account_status = 'active'`
  );
  const [[activeJobs]] = await queryable.query(
    "SELECT COUNT(*) AS total FROM job_posts WHERE status = 'active' AND (closing_date IS NULL OR closing_date >= CURDATE())"
  );

  const referred = num(ref.total);
  const placedTotal = num(placed.total);
  const rate = referred > 0 ? Math.round((placedTotal / referred) * 1000) / 10 : null;

  return {
    format: 'temporary',
    title: 'PESO Statistical Performance Reporting System',
    section: 'Public Employment Services through PESO',
    peso: 'Misamis Oriental',
    period: { from: period.from, to: period.to, days: period.days, label: periodLabel(period.from, period.to) },
    generated_at: phNowLabel(),
    public_employment_services: {
      job_vacancies_solicited: { total: num(vac.vacancies), job_posts: num(vac.posts) },
      // A new account has only a name until the NSRP form is filled in, so Sex can still be blank.
      job_applicants_registered: { total: num(reg.total), female: num(reg.female), sex_not_given: num(reg.sex_not_given) },
      job_applicants_referred: { total: referred, female: num(ref.female), referral_entries: num(ref.entries) },
      referred_for_placement: { total: referred, female: num(ref.female) },
      referred_for_training: null,
      job_applicants_placed: { total: placedTotal, female: num(placed.female), hired_applications: num(placed.applications) },
      placed_by_sector: null,
      placement_rate: rate,
    },
    peso_link_activity: {
      nsrp_profiles_verified: num(verified.total),
      nsrp_pages_scanned: num(scans.pages),
      nsrp_pages_confirmed: num(scans.confirmed),
      active_employers: num(employers.total),
      active_job_posts: num(activeJobs.total),
    },
    notes: [
      'Temporary format, to be adjusted after PESO Misamis Oriental confirms its report format.',
      'Placed and referred in the same period may be different people (someone referred last month can be placed this month), so the placement rate can be above 100%.',
      'Other SPRS programs (SPES, GIP, JobStart, LMI, Job Fairs, PEAs, Career Guidance, DILEEP, TUPAD) are handled by PESO outside PESO-Link.',
      'Active employers and active job posts are counted as of the day this report was made.',
    ],
  };
}

module.exports = { readPeriod, buildSprsReport, periodLabel, parseDay, MAX_DAYS };
