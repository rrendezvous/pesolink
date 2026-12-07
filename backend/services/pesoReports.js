// ============================================================
// PESO's own monthly reports (formats from the files PESO Misamis Oriental shared, October 2025 samples):
//   1. Job Applicants Registered and Referred  (list + GENDER / REGISTERED / REFERRED summary)
//   2. Job Applicants Placed                   (list + GENDER / PLACED summary; placed = Hired in PESO-Link)
//   3. Labor Market Information (LMI) numbers  (registered by sex and age group, vacancies, placed)
// Only what PESO-Link records is filled in. Not recorded (left out): Local / Overseas / Government split,
// TUPAD and other programs, PESO's written analysis and activities.
// Counting rules are the same as the SPRS report (services/sprsReport.js, docs/REPORTS_COUNTING_RULES.md):
//   registered = job seeker account made in the period; referred = a PESO-Referred entry in the period;
//   placed = an application still Hired whose latest Hired change is in the period. People are counted once.
// Read-only: every query here is a SELECT.
// ============================================================

const { periodLabel } = require('./sprsReport');

const PH_OFFSET_SEC = 8 * 60 * 60;
const num = (v) => Number(v || 0);
const upper = (v) => String(v ?? '').trim().toUpperCase();

/** "DELA CRUZ, JUAN SANTOS JR." (PESO lists SURNAME, FIRST MIDDLE). */
function fullName(p) {
  const last = upper(p.last_name);
  const rest = [p.first_name, p.middle_name, p.suffix].map(upper).filter(Boolean).join(' ');
  return last && rest ? `${last}, ${rest}` : last || rest;
}

/** Age in whole years on `day` ('YYYY-MM-DD'), or null. */
function ageOn(dob, day) {
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const [y, m, d] = dob.split('-').map(Number);
  const [ty, tm, td] = day.split('-').map(Number);
  let age = ty - y;
  if (tm < m || (tm === m && td < d)) age -= 1;
  return age >= 0 ? age : null;
}

const sexLetter = (g) => (g === 'male' ? 'M' : g === 'female' ? 'F' : '');
const CIVIL = { single: 'Single', married: 'Married', widowed: 'Widowed', separated: 'Separated', 'live-in': 'Live-in' };

/** "12/05/2026" (mm/dd/yyyy, Philippine time) from UNIX seconds. */
function phDay(sec) {
  const d = new Date((Number(sec) + PH_OFFSET_SEC) * 1000);
  const p = (x) => String(x).padStart(2, '0');
  return `${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())}/${d.getUTCFullYear()}`;
}

/** "For the Month of December 2026" for a whole calendar month, else "For the Period ...". */
function periodTitle(from, to) {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const lastDay = new Date(Date.UTC(fy, fm, 0)).getUTCDate();
  if (fy === ty && fm === tm && fd === 1 && td === lastDay) {
    const month = new Date(Date.UTC(fy, fm - 1, 1)).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });
    return `For the Month of ${month} ${fy}`;
  }
  return `For the Period ${periodLabel(from, to)}`;
}

const AGE_GROUPS = [
  { label: '15-24', min: 15, max: 24 },
  { label: '25-34', min: 25, max: 34 },
  { label: '35-44', min: 35, max: 44 },
  { label: '45-54', min: 45, max: 54 },
  { label: '55-64', min: 55, max: 64 },
  { label: '65 and above', min: 65, max: 200 },
];

const PERSON_COLUMNS = `js.id, js.first_name, js.middle_name, js.last_name, d.suffix,
  DATE_FORMAT(js.date_of_birth, '%Y-%m-%d') AS dob, js.gender, js.civil_status, js.city, js.province,
  js.education_level, js.years_of_experience, js.employment_status, js.preferred_occupation`;

/** Builds the three reports for a checked period (from sprsReport.readPeriod). */
async function buildPesoReports(queryable, period) {
  const range = [period.startSec, period.endSec];

  // Registered in the period (deactivated accounts still count, as in the SPRS report)
  const [registered] = await queryable.query(
    `SELECT ${PERSON_COLUMNS}
     FROM users u JOIN job_seekers js ON js.user_id = u.id
     LEFT JOIN job_seeker_nsrp_details d ON d.job_seeker_id = js.id
     WHERE u.role = 'job_seeker' AND UNIX_TIMESTAMP(u.created_at) >= ? AND UNIX_TIMESTAMP(u.created_at) < ?`,
    range
  );
  // Job seeker accounts without a profile row (should not happen) still count in the totals
  const [[regAll]] = await queryable.query(
    `SELECT COUNT(*) AS total FROM users u
     WHERE u.role = 'job_seeker' AND UNIX_TIMESTAMP(u.created_at) >= ? AND UNIX_TIMESTAMP(u.created_at) < ?`,
    range
  );

  // PESO-Referred entries in the period: one per application (the latest entry in the period)
  const [referrals] = await queryable.query(
    `SELECT ${PERSON_COLUMNS}, jp.job_title, e.company_name, r.referred_at
     FROM (
       SELECT ash.application_id, MAX(UNIX_TIMESTAMP(ash.changed_at)) AS referred_at
       FROM application_status_history ash
       WHERE ash.status_type = 'referral' AND ash.new_status = 'peso_referred'
         AND UNIX_TIMESTAMP(ash.changed_at) >= ? AND UNIX_TIMESTAMP(ash.changed_at) < ?
       GROUP BY ash.application_id
     ) r
     JOIN job_applications ja ON ja.id = r.application_id
     JOIN job_seekers js ON js.id = ja.job_seeker_id
     LEFT JOIN job_seeker_nsrp_details d ON d.job_seeker_id = js.id
     JOIN job_posts jp ON jp.id = ja.job_post_id
     JOIN employers e ON e.id = jp.employer_id
     ORDER BY r.referred_at, ja.id`,
    range
  );

  // Placed: still Hired, latest Hired change in the period
  const [placedRows] = await queryable.query(
    `SELECT ${PERSON_COLUMNS}, h.hired_at, h.referral_status, jp.job_title, e.company_name
     FROM (
       SELECT ja.id, ja.job_seeker_id, ja.job_post_id, ja.referral_status, MAX(UNIX_TIMESTAMP(ash.changed_at)) AS hired_at
       FROM job_applications ja
       JOIN application_status_history ash
         ON ash.application_id = ja.id AND ash.status_type = 'application' AND ash.new_status = 'hired'
       WHERE ja.application_status = 'hired'
       GROUP BY ja.id, ja.job_seeker_id, ja.job_post_id, ja.referral_status
     ) h
     JOIN job_seekers js ON js.id = h.job_seeker_id
     LEFT JOIN job_seeker_nsrp_details d ON d.job_seeker_id = js.id
     JOIN job_posts jp ON jp.id = h.job_post_id
     JOIN employers e ON e.id = jp.employer_id
     WHERE h.hired_at >= ? AND h.hired_at < ?
     ORDER BY h.hired_at, h.id`,
    range
  );

  // Job vacancies solicited: vacancies of job posts posted in the period (drafts left out)
  const [[vac]] = await queryable.query(
    `SELECT COALESCE(SUM(vacancies), 0) AS vacancies, COUNT(*) AS posts
     FROM job_posts
     WHERE status <> 'draft' AND UNIX_TIMESTAMP(posted_at) >= ? AND UNIX_TIMESTAMP(posted_at) < ?`,
    range
  );

  // ---- 1. Registered and Referred: everyone registered OR referred in the period, one row each ----
  const people = new Map();
  const personRow = (p) => ({
    job_seeker_id: p.id,
    name: fullName(p),
    address: [p.city, p.province].map(upper).filter(Boolean).join(', '),
    skills: upper(p.preferred_occupation),
    age: ageOn(p.dob, period.to),
    sex: sexLetter(p.gender),
    civil_status: CIVIL[p.civil_status] || '',
    education: upper(p.education_level),
    years_experience: num(p.years_of_experience) > 0 ? num(p.years_of_experience) : null,
    employment_status: upper(p.employment_status),
    registered: false,
    referred_as: [],
    referred_to: [],
    gender: p.gender || null,
  });
  for (const p of registered) {
    const row = personRow(p);
    row.registered = true;
    people.set(p.id, row);
  }
  for (const r of referrals) {
    if (!people.has(r.id)) people.set(r.id, personRow(r));
    const row = people.get(r.id);
    row.referred_as.push(upper(r.job_title));
    row.referred_to.push(upper(r.company_name));
  }
  const listRows = [...people.values()].sort((a, b) => a.name.localeCompare(b.name) || a.job_seeker_id - b.job_seeker_id);

  const bySex = (rows, pick) => {
    const out = { male: 0, female: 0, not_given: 0, total: 0 };
    for (const r of rows) {
      if (!pick(r)) continue;
      out.total += 1;
      if (r.gender === 'male') out.male += 1;
      else if (r.gender === 'female') out.female += 1;
      else out.not_given += 1;
    }
    return out;
  };
  const regSummary = bySex(listRows, (r) => r.registered);
  // Accounts with no profile row: not in the list, but still registered (sex not given)
  const missing = num(regAll.total) - regSummary.total;
  if (missing > 0) { regSummary.not_given += missing; regSummary.total += missing; }
  const refSummary = bySex(listRows, (r) => r.referred_as.length > 0);

  // ---- 2. Placed (one row per hired application; summary counts people) ----
  const placedList = placedRows.map((p) => {
    const referred = p.referral_status === 'peso_referred';
    return {
      job_seeker_id: p.id,
      name: fullName(p),
      last_referred_as: referred ? upper(p.job_title) : '',
      last_referred_to: referred ? upper(p.company_name) : '',
      placed_as: upper(p.job_title),
      placed_to: upper(p.company_name),
      date: phDay(p.hired_at),
      gender: p.gender || null,
    };
  });
  const placedPeople = new Map();
  for (const p of placedList) placedPeople.set(p.job_seeker_id, p);
  const placedSummary = bySex([...placedPeople.values()], () => true);

  // ---- 3. LMI numbers ----
  const regPeople = listRows.filter((r) => r.registered);
  const ageGroups = AGE_GROUPS.map((g) => ({
    label: g.label,
    total: regPeople.filter((r) => r.age !== null && r.age >= g.min && r.age <= g.max).length,
  }));
  const under15 = regPeople.filter((r) => r.age !== null && r.age < 15).length;
  if (under15) ageGroups.unshift({ label: 'Below 15', total: under15 });
  ageGroups.push({ label: 'Not given', total: regSummary.total - ageGroups.reduce((s, g) => s + g.total, 0) });
  const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 10000) / 100 : null);

  return {
    format: 'peso-2025',
    office: {
      republic: 'Republic of the Philippines',
      province: 'PROVINCE OF MISAMIS ORIENTAL',
      office: 'PUBLIC EMPLOYMENT SERVICES OFFICE',
      website: 'www.misamisoriental.gov.ph',
    },
    period: { from: period.from, to: period.to, days: period.days, label: periodLabel(period.from, period.to), title: periodTitle(period.from, period.to) },
    registered_referred: {
      title: 'JOB APPLICANTS REGISTERED AND REFERRED',
      rows: listRows.map(({ gender, registered: reg, job_seeker_id, ...r }) => ({ ...r, registered: reg })),
      summary: { registered: regSummary, referred: refSummary },
    },
    placed: {
      title: 'JOB APPLICANTS PLACED',
      rows: placedList.map(({ gender, job_seeker_id, ...r }) => r),
      summary: placedSummary,
    },
    lmi: {
      title: 'LABOR MARKET INFORMATION UPDATES',
      registered: {
        ...regSummary,
        female_percent: pct(regSummary.female, regSummary.total),
        male_percent: pct(regSummary.male, regSummary.total),
      },
      age_groups: ageGroups,
      vacancies_solicited: { total: num(vac.vacancies), job_posts: num(vac.posts) },
      referred: refSummary.total,
      placed: placedSummary.total,
      placed_percent_of_referred: pct(placedSummary.total, refSummary.total),
    },
    notes: [
      'Placed = the employer marked the application Hired in PESO-Link (still Hired, Hired in this period).',
      'Skills column = the job seeker\'s Preferred Occupation from the NSRP form.',
      'Age is counted on the last day of the period.',
      'Not recorded in PESO-Link (to be added by PESO): Local / Overseas / Government split, TUPAD and other programs, and the written analysis.',
    ],
  };
}

/** PESO writes "-" in a cell with no answer (blank or N/A). */
function dash(v) {
  const t = v === null || v === undefined ? '' : String(v).trim();
  return t === '' || /^N\/?A$/i.test(t) ? '-' : v;
}

module.exports = { dash, buildPesoReports, fullName, ageOn, periodTitle, AGE_GROUPS };
