// End-to-end checks: PESO Admin reports (PESO Misamis Oriental's own 4 reports: Registered and Referred, Placed,
// Job Vacancies Solicited, LMI) and the local / overseas rule for work locations (services/workLocation.js).
// Counting rules: docs/REPORTS_COUNTING_RULES.md.
// Records are made through the API, then their dates are moved into a past test period (March 2001) right at the
// edges of the period in Philippine time, so every number is known exactly. Run on a freshly reset test database.
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const backendDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
require('dotenv').config({ path: path.join(backendDir, '.env') });
const mysql = require('mysql2/promise');

const BASE = process.env.BASE || 'http://localhost:8001/api';
const DB_NAME = process.env.DEMO_DB || 'peso_link_demo';
if (DB_NAME === 'peso_link_misor') {
  console.error('Refusing to run on the real database (peso_link_misor).');
  process.exit(1);
}
let pass = 0;
let fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  PASS ${name}`); } else { fail++; console.log(`  FAIL ${name} ${extra}`); }
}
async function call(method, p, token, body) {
  const r = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await r.json(); } catch {}
  return { status: r.status, data };
}
const login = async (email, password) => (await call('POST', '/auth/login', null, { email, password })).data?.token;
const conn = await mysql.createConnection({
  host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', database: DB_NAME,
});
// Philippine time -> UNIX seconds. ph('2001-03-01 00:30') = 2001-02-28 16:30 UTC.
const ph = (s) => Date.parse(`${s.replace(' ', 'T')}:00+08:00`) / 1000;
const setTime = (table, column, id, phTime) => conn.query(`UPDATE ${table} SET ${column} = FROM_UNIXTIME(?) WHERE id = ?`, [ph(phTime), id]);
const report = (token, from, to) => call('GET', `/admin/reports/peso?from=${from}&to=${to}`, token);

const adminT = await login('admin@peso.gov.ph', 'Admin@123');
const empT = await login('hr@techcorp.ph', 'Test@123');
const mariaT = await login('maria.santos@example.com', 'Test@123');
const anaT = await login('ana.bautista@example.com', 'Test@123');
const seekerOf = async (email) => (await conn.query(
  'SELECT js.id, js.user_id FROM job_seekers js JOIN users u ON u.id = js.user_id WHERE u.email = ?', [email]))[0][0];
const maria = await seekerOf('maria.santos@example.com');
const ana = await seekerOf('ana.bautista@example.com');
await conn.query("UPDATE job_seekers SET gender = 'female' WHERE id = ?", [maria.id]);
await conn.query("UPDATE job_seekers SET gender = 'male' WHERE id = ?", [ana.id]);

console.log('\n=== Access and period checks ===');
check('employer cannot open the report -> 403', (await report(empT, '2001-03-01', '2001-03-31')).status === 403);
check('job seeker cannot open the report -> 403', (await report(mariaT, '2001-03-01', '2001-03-31')).status === 403);
check('no login -> 401', (await report(null, '2001-03-01', '2001-03-31')).status === 401);
check('missing dates -> 400', (await call('GET', '/admin/reports/peso', adminT)).status === 400);
check('end before start -> 400', (await report(adminT, '2001-03-31', '2001-03-01')).status === 400);
check('not a real date (Feb 30) -> 400', (await report(adminT, '2001-02-30', '2001-03-01')).status === 400);
check('more than 366 days -> 400', (await report(adminT, '2000-01-01', '2001-03-31')).status === 400);
const empty = await report(adminT, '1999-01-01', '1999-01-31');
check('a period with no records: no rows, zero totals, percent none',
  empty.status === 200 && empty.data.registered_referred.rows.length === 0 && empty.data.registered_referred.summary.registered.total === 0
  && empty.data.placed.summary.total === 0 && empty.data.lmi.placed_percent_of_referred === null, JSON.stringify(empty.data));

console.log('\n=== Test data at the edges of March 2001 (Philippine time) ===');
// Registered: A in (00:30 on the first day), B out (11:30 PM the day before), C in (11:59 PM on the last day), D out.
const stamp = Date.now();
const regs = [];
for (const [key, gender] of [['a', 'female'], ['b', 'female'], ['c', null], ['d', 'female']]) { // C: Sex not given yet
  const email = `report.${key}.${stamp}@example.com`;
  const r = await call('POST', '/auth/register', null, { email, password: 'Test@123', role: 'job_seeker', profile: { first_name: `Report${key}`, last_name: 'Test' } });
  const s = await seekerOf(email);
  await conn.query('UPDATE job_seekers SET gender = ? WHERE id = ?', [gender, s.id]);
  regs.push({ key, status: r.status, ...s });
}
check('4 test job seekers registered', regs.every((r) => r.status === 201));
await setTime('users', 'created_at', regs[0].user_id, '2001-03-01 00:30');
await setTime('users', 'created_at', regs[1].user_id, '2001-02-28 23:30');
await setTime('users', 'created_at', regs[2].user_id, '2001-03-31 23:59');
await setTime('users', 'created_at', regs[3].user_id, '2001-04-01 00:00');

// Job posts: P1 (3 vacancies) in, P2 (4 vacancies) out (April), P3 (5 vacancies) in but a draft.
const post = async (title, vacancies, location = 'Cagayan de Oro City', token = empT) => (await call('POST', '/employer/jobs', token, {
  job_title: title, job_description: 'Report test post.', job_type: 'full-time', location, vacancies,
})).data;
const p1 = await post(`Report Test P1 ${stamp}`, 3);
const p2 = await post(`Report Test P2 ${stamp}`, 4);
const p3 = await post(`Report Test P3 ${stamp}`, 5);
const pid = (p) => p?.job?.id || p?.job_id || p?.id;
check('3 test job posts made', !!pid(p1) && !!pid(p2) && !!pid(p3), JSON.stringify(p1));
await setTime('job_posts', 'posted_at', pid(p1), '2001-03-10 09:00');
await setTime('job_posts', 'posted_at', pid(p2), '2001-04-02 09:00');
await setTime('job_posts', 'posted_at', pid(p3), '2001-03-11 09:00');
await conn.query("UPDATE job_posts SET status = 'draft' WHERE id = ?", [pid(p3)]);
// Job Vacancies Solicited: P4 overseas (Dubai, UAE; same company as P1, so it is in both parts), P5 local
// (El Salvador City is a city in Misamis Oriental, not the country), P6 a closed post (still counted).
const empT2 = await login('hr@northstar.ph', 'Test@123');
const p4 = await post(`Report Test P4 ${stamp}`, 6, 'Dubai, UAE');
const p5 = await post(`Report Test P5 ${stamp}`, 2, 'El Salvador City', empT2);
const p6 = await post(`Report Test P6 ${stamp}`, 1, 'Tagoloan, Misamis Oriental', empT2);
check('3 more test job posts made (overseas, El Salvador City, closed)', !!pid(p4) && !!pid(p5) && !!pid(p6), JSON.stringify(p5));
await setTime('job_posts', 'posted_at', pid(p4), '2001-03-12 09:00');
await setTime('job_posts', 'posted_at', pid(p5), '2001-03-31 23:59');
await setTime('job_posts', 'posted_at', pid(p6), '2001-03-01 00:00');
await conn.query("UPDATE job_posts SET status = 'closed' WHERE id = ?", [pid(p6)]);

// Referrals (PESO-verified Maria and Ana apply), dates moved through the status history.
const apply = async (token, jobId) => (await call('POST', '/applications', token, { job_post_id: jobId })).data;
const m1 = await apply(mariaT, pid(p1));
const a1 = await apply(anaT, pid(p1));
const a2 = await apply(anaT, pid(p2));
const m2 = await apply(mariaT, pid(p2));
const appId = (r) => r?.application?.id || r?.application_id || r?.id;
check('4 test applications made (all PESO-referred)', !!appId(m1) && !!appId(a1) && !!appId(a2) && !!appId(m2), JSON.stringify(m1));
const moveHistory = async (applicationId, type, newStatus, phTime) => conn.query(
  `UPDATE application_status_history SET changed_at = FROM_UNIXTIME(?)
   WHERE application_id = ? AND status_type = ? AND new_status = ?`, [ph(phTime), applicationId, type, newStatus]);
await moveHistory(appId(m1), 'referral', 'peso_referred', '2001-03-05 10:00'); // in
await moveHistory(appId(a1), 'referral', 'peso_referred', '2001-03-06 10:00'); // in
await moveHistory(appId(a2), 'referral', 'peso_referred', '2001-04-01 00:00'); // out (first minute of April)
await moveHistory(appId(m2), 'referral', 'peso_referred', '2001-03-31 23:59'); // in (last minute of March): Maria referred twice
// applied_at is NOT used: set it inside March for the April referral to prove it.
await setTime('job_applications', 'applied_at', appId(a2), '2001-03-15 10:00');

// Hires: Maria P1 hired in March (placed). Ana P1 hired in March then moved back (not placed).
// Ana P2 hired in April (placed in April, not March).
const setStatus = (id, status) => call('PUT', `/employer/applications/${id}/status`, empT, { status });
check('Maria P1 -> Hired', (await setStatus(appId(m1), 'hired')).status === 200);
await moveHistory(appId(m1), 'application', 'hired', '2001-03-20 10:00');
check('Ana P1 -> Hired', (await setStatus(appId(a1), 'hired')).status === 200);
await moveHistory(appId(a1), 'application', 'hired', '2001-03-21 10:00');
check('Ana P1 -> back to For Interview', (await setStatus(appId(a1), 'for_interview')).status === 200);
await moveHistory(appId(a1), 'application', 'for_interview', '2001-03-22 10:00');
check('Ana P2 -> Hired', (await setStatus(appId(a2), 'hired')).status === 200);
await moveHistory(appId(a2), 'application', 'hired', '2001-04-03 10:00');

// Activity: one verified profile and one scanned page in March.
await conn.query("UPDATE job_seekers SET nsrp_reviewed_at = FROM_UNIXTIME(?) WHERE id = ? AND nsrp_status = 'verified'", [ph('2001-03-07 10:00'), maria.id]);
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const up = await call('POST', '/nsrp/upload', mariaT, { image_base64: PNG });
check('a test page uploaded', up.status === 201 && !!up.data?.upload_id);
await conn.query('UPDATE uploaded_nsrp_forms SET uploaded_at = FROM_UNIXTIME(?), ocr_confirmed = TRUE WHERE id = ?', [ph('2001-03-08 10:00'), up.data.upload_id]);

console.log('\n=== Period edges (Philippine time) ===');
const countRows = async () => (await conn.query(
  `SELECT (SELECT COUNT(*) FROM users) u, (SELECT COUNT(*) FROM job_applications) a,
          (SELECT COUNT(*) FROM application_status_history) h, (SELECT COUNT(*) FROM notifications) n,
          (SELECT COUNT(*) FROM job_posts) p`))[0][0];
console.log('\n=== Other periods ===');
const sumOf = (d) => ({ reg: d.registered_referred.summary.registered, ref: d.registered_referred.summary.referred, placed: d.placed.summary.total });
const apr1 = sumOf((await report(adminT, '2001-04-01', '2001-04-01')).data);
check('April 1 only: Ana referred at 12:00 AM -> registered 1, referred 1', apr1.reg.total === 1 && apr1.ref.total === 1, JSON.stringify(apr1));
const aprData = (await report(adminT, '2001-04-01', '2001-04-30')).data;
check('April: Ana placed (P2), vacancies 4 (P2)', aprData.placed.summary.total === 1 && aprData.placed.summary.female === 0 && aprData.lmi.vacancies_solicited.total === 4, JSON.stringify(aprData.lmi));
check('April placed out of referred: 1 / 1 = 100%', aprData.lmi.placed_percent_of_referred === 100);
const feb28 = sumOf((await report(adminT, '2001-02-28', '2001-02-28')).data);
check('Feb 28: B made an account but is not verified or referred -> not counted', feb28.reg.total === 0 && feb28.ref.total === 0, JSON.stringify(feb28));
const lastDay = sumOf((await report(adminT, '2001-03-31', '2001-03-31')).data);
check('Mar 31 only: Maria referred at 11:59 PM -> registered 1, referred 1 (C\'s new account not counted)', lastDay.reg.total === 1 && lastDay.reg.female === 1 && lastDay.ref.total === 1, JSON.stringify(lastDay));
const hiredOnlyData = (await report(adminT, '2001-03-20', '2001-03-20')).data;
check('placed but not referred in the same period: percent is none when referred is 0', hiredOnlyData.placed.summary.total === 1 && hiredOnlyData.lmi.referred === 0 && hiredOnlyData.lmi.placed_percent_of_referred === null, JSON.stringify(hiredOnlyData.lmi));

console.log('\n=== Download links ===');
const ROOT = BASE.replace(/\/api$/, '');
const link = await call('POST', '/admin/reports/peso/link?from=2001-03-01&to=2001-03-31&format=pdf', adminT);
check('PESO Admin gets a download link (2 minutes)', link.status === 200 && /^\/api\/admin\/reports\/file\//.test(link.data?.url) && link.data.expires_in === 120, JSON.stringify(link.data));
check('employer cannot get a report link -> 403', (await call('POST', '/admin/reports/peso/link?from=2001-03-01&to=2001-03-31&format=pdf', empT)).status === 403);
check('job seeker cannot get a report link -> 403', (await call('POST', '/admin/reports/peso/link?from=2001-03-01&to=2001-03-31&format=pdf', mariaT)).status === 403);
check('no login -> 401', (await call('POST', '/admin/reports/peso/link?from=2001-03-01&to=2001-03-31&format=pdf')).status === 401);
check('bad period -> 400 (no link)', (await call('POST', '/admin/reports/peso/link?from=2001-03-31&to=2001-03-01&format=pdf', adminT)).status === 400);
const file = await fetch(ROOT + link.data.url);
check('the link downloads the PDF without a login header', file.status === 200 && file.headers.get('content-type') === 'application/pdf');
check('the old SPRS report is gone (404)', (await call('GET', '/admin/reports/sprs?from=2001-03-01&to=2001-03-31', adminT)).status === 404
  && (await call('POST', '/admin/reports/sprs/pdf-link?from=2001-03-01&to=2001-03-31', adminT)).status === 404);
check('a broken code -> 401 with a plain message', (await fetch(`${ROOT}/api/admin/reports/file/not-a-code`)).status === 401);
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const reportKey = crypto.createHmac('sha256', String(process.env.JWT_SECRET)).update('report-pdf-download').digest();
const expired = jwt.sign({ by: 1, from: '2001-03-01', to: '2001-03-31', kind: 'peso', fmt: 'pdf' }, reportKey, { audience: 'report-pdf', expiresIn: -10, algorithm: 'HS256' });
check('an expired code -> 401', (await fetch(`${ROOT}/api/admin/reports/file/${expired}`)).status === 401);
check('a login token cannot be used as a report code -> 401', (await fetch(`${ROOT}/api/admin/reports/file/${adminT}`)).status === 401);
const nsrpLink = (await call('POST', `/nsrp-pdf/link/${maria.id}`, adminT)).data?.url;
const nsrpCode = nsrpLink?.split('/').pop();
check('an NSRP download code cannot open a report -> 401', !!nsrpCode && (await fetch(`${ROOT}/api/admin/reports/file/${nsrpCode}`)).status === 401);
const reportCode = link.data.url.split('/').pop();
check('a report code cannot open an NSRP form', (await fetch(`${ROOT}/api/nsrp-pdf/file/${reportCode}`)).status === 401);
const employerUser = (await conn.query("SELECT id FROM users WHERE email = 'hr@techcorp.ph'"))[0][0].id;
const oldSprs = jwt.sign({ by: (await conn.query("SELECT id FROM users WHERE email = 'admin@peso.gov.ph'"))[0][0].id, from: '2001-03-01', to: '2001-03-31' }, reportKey, { audience: 'report-pdf', expiresIn: 60, algorithm: 'HS256' });
check('an old SPRS download code (from before the change) -> 401', (await fetch(`${ROOT}/api/admin/reports/file/${oldSprs}`)).status === 401);

console.log('\n=== PESO\'s own reports (Registered and Referred, Placed, LMI) ===');
const zlib = require('zlib');
/** Text of each file inside an .xlsx (zip) answer. */
function unzipText(buf) {
  const files = {};
  let at = 0;
  while (buf.readUInt32LE(at) === 0x04034b50) {
    const method = buf.readUInt16LE(at + 8);
    const size = buf.readUInt32LE(at + 18);
    const nameLen = buf.readUInt16LE(at + 26);
    const extraLen = buf.readUInt16LE(at + 28);
    const name = buf.slice(at + 30, at + 30 + nameLen).toString('utf8');
    const data = buf.slice(at + 30 + nameLen + extraLen, at + 30 + nameLen + extraLen + size);
    files[name] = (method === 8 ? zlib.inflateRawSync(data) : data).toString('utf8');
    at += 30 + nameLen + extraLen + size;
  }
  return files;
}
const peso = (token, from, to) => call('GET', `/admin/reports/peso?from=${from}&to=${to}`, token);
check('employer cannot open PESO reports -> 403', (await peso(empT, '2001-03-01', '2001-03-31')).status === 403);
check('job seeker cannot open PESO reports -> 403', (await peso(mariaT, '2001-03-01', '2001-03-31')).status === 403);
check('PESO reports: bad period -> 400', (await peso(adminT, '2001-03-31', '2001-03-01')).status === 400);
const beforePeso = await countRows();
const pm = await peso(adminT, '2001-03-01', '2001-03-31');
check('PESO reports answer 200', pm.status === 200, JSON.stringify(pm.data)?.slice(0, 300));
check('PESO reports change nothing', JSON.stringify(beforePeso) === JSON.stringify(await countRows()));
check('title "For the Month of March 2001" (whole month)', pm.data.period.title === 'For the Month of March 2001', pm.data.period.title);
check('a custom range says "For the Period ..."', (await peso(adminT, '2001-03-05', '2001-03-20')).data.period.title === 'For the Period March 5-20, 2001');
check('office header copied from PESO\'s file', pm.data.office.province === 'PROVINCE OF MISAMIS ORIENTAL' && pm.data.office.office === 'PUBLIC EMPLOYMENT SERVICES OFFICE');
const rr = pm.data.registered_referred;
check('list: only verified job seekers referred in March (Maria, Ana); new accounts A and C are not listed', rr.rows.length === 2
  && !rr.rows.some((r) => /REPORT[A-D]/.test(r.name)), JSON.stringify(rr.rows.map((r) => r.name)));
const rowOf = (re) => rr.rows.find((r) => re.test(r.name));
const rowM = rowOf(/^SANTOS, MARIA/);
check('name as SURNAME, FIRST (PESO\'s format)', /^SANTOS, MARIA/.test(rowM?.name || ''), rowM?.name);
check('Maria: one row, both March referrals (P1 then P2) to TECHCORP', rowM?.registered === true && rowM.referred_as.length === 2
  && rowM.referred_as[0] === `REPORT TEST P1 ${stamp}` && rowM.referred_as[1] === `REPORT TEST P2 ${stamp}` && /TECHCORP/.test(rowM.referred_to[0]), JSON.stringify(rowM));
check('Ana: only the March referral (the April one is left out)', rowOf(/ANA/)?.referred_as.length === 1);
check('summary REGISTERED counts people: 2 (female 1 Maria, male 1 Ana)',
  JSON.stringify(rr.summary.registered) === JSON.stringify({ male: 1, female: 1, not_given: 0, total: 2 }), JSON.stringify(rr.summary.registered));
check('summary REFERRED counts referrals: 3 (female 2 Maria, male 1 Ana)',
  JSON.stringify(rr.summary.referred) === JSON.stringify({ male: 1, female: 2, not_given: 0, total: 3 }), JSON.stringify(rr.summary.referred));
const pl = pm.data.placed;
check('placed: Maria only (still Hired); Ana moved back is not placed', pl.rows.length === 1 && /^SANTOS, MARIA/.test(pl.rows[0].name), JSON.stringify(pl.rows));
check('placed row: As/To = the job and company, date 03/20/2001 (Hired date, PH time)',
  pl.rows[0]?.placed_as === `REPORT TEST P1 ${stamp}` && /TECHCORP/.test(pl.rows[0].placed_to) && pl.rows[0].date === '03/20/2001', JSON.stringify(pl.rows[0]));
check('placed row: Last Referred filled (the application was PESO-Referred)', pl.rows[0]?.last_referred_as === pl.rows[0]?.placed_as);
check('placed summary: female 1, total 1', pl.summary.female === 1 && pl.summary.total === 1);
const aprPeso = (await peso(adminT, '2001-04-01', '2001-04-30')).data;
check('April: Ana placed (P2), date 04/03/2001', aprPeso.placed.rows.length === 1 && /ANA/.test(aprPeso.placed.rows[0].name) && aprPeso.placed.rows[0].date === '04/03/2001');
const lmi = pm.data.lmi;
check('LMI registered: 2, female 50.00%, male 50.00%', lmi.registered.total === 2 && lmi.registered.female_percent === 50 && lmi.registered.male_percent === 50, JSON.stringify(lmi.registered));
check('LMI age groups: PSA groups + Not given (last), adding up to 2', lmi.age_groups[lmi.age_groups.length - 1].label === 'Not given'
  && lmi.age_groups.reduce((t, g) => t + g.total, 0) === 2, JSON.stringify(lmi.age_groups));
check('LMI vacancies solicited: 12 from 4 posts (P1 3 + P4 6 + P5 2 + closed P6 1; April P2 and draft P3 left out)',
  lmi.vacancies_solicited.total === 12 && lmi.vacancies_solicited.job_posts === 4, JSON.stringify(lmi.vacancies_solicited));
check('LMI vacancies: local 6 (50.00%), overseas 6 (50.00%)', lmi.vacancies_solicited.local === 6 && lmi.vacancies_solicited.overseas === 6
  && lmi.vacancies_solicited.local_percent === 50 && lmi.vacancies_solicited.overseas_percent === 50, JSON.stringify(lmi.vacancies_solicited));
const vs = pm.data.vacancies;
check('Job Vacancies Solicited: title, LOCAL and OVERSEAS parts', vs?.title === 'JOB VACANCIES SOLICITED'
  && vs.local.title === 'LOCAL JOB VACANCIES UPDATES' && vs.overseas.title === 'OVERSEAS JOB VACANCIES UPDATES', JSON.stringify(vs));
const ourLocal = vs.local.companies.map((c) => ({ ...c, jobs: c.jobs.filter((j) => j.position.includes(String(stamp))) })).filter((c) => c.jobs.length);
check('local part: companies in order of their first post (Northstar P6 on Mar 1, then TechCorp P1); jobs in post order',
  ourLocal.length === 2 && /NORTHSTAR/.test(ourLocal[0].company) && /TECHCORP/.test(ourLocal[1].company)
  && ourLocal[0].jobs.map((j) => j.position).join() === `REPORT TEST P6 ${stamp},REPORT TEST P5 ${stamp}`, JSON.stringify(ourLocal));
check('local part: company totals (Northstar 3, TechCorp 3), El Salvador City counted as local', ourLocal[0].total === 3 && ourLocal[1].total === 3
  && ourLocal[0].jobs[1].location === 'EL SALVADOR CITY' && vs.local.total === 6);
check('overseas part: TechCorp, P4, 6 vacancies, DUBAI, UAE (the same company is in both parts)', vs.overseas.companies.length === 1
  && /TECHCORP/.test(vs.overseas.companies[0].company) && vs.overseas.companies[0].jobs[0].location === 'DUBAI, UAE'
  && vs.overseas.companies[0].total === 6 && vs.overseas.total === 6, JSON.stringify(vs.overseas));
check('Job Vacancies Solicited total = LMI total (same job posts)', vs.total === lmi.vacancies_solicited.total && vs.local.total + vs.overseas.total === vs.total);
check('LMI placed out of referred: 1 / 3 = 33.33%', lmi.referred === 3 && lmi.placed === 1 && lmi.placed_percent_of_referred === 33.33, JSON.stringify(lmi));
const emptyPeso = (await peso(adminT, '1999-01-01', '1999-01-31')).data;
check('empty period: no rows, zero totals, percent none', emptyPeso.registered_referred.rows.length === 0 && emptyPeso.placed.rows.length === 0 && emptyPeso.lmi.placed_percent_of_referred === null);
check('empty period: no vacancies, local/overseas percent none', emptyPeso.vacancies.total === 0 && !emptyPeso.vacancies.local.companies.length
  && !emptyPeso.vacancies.overseas.companies.length && emptyPeso.lmi.vacancies_solicited.local_percent === null && emptyPeso.lmi.vacancies_solicited.overseas_percent === null);

// Age: counted on the last day of the period
const [[anaDob]] = await conn.query("SELECT DATE_FORMAT(date_of_birth, '%Y-%m-%d') AS d FROM job_seekers WHERE id = ?", [ana.id]);
await conn.query("UPDATE job_seekers SET date_of_birth = '1980-03-31' WHERE id = ?", [ana.id]);
const ageRow = (await peso(adminT, '2001-03-01', '2001-03-31')).data.registered_referred.rows.find((r) => /ANA/.test(r.name));
const ageRow2 = (await peso(adminT, '2001-03-01', '2001-03-30')).data.registered_referred.rows.find((r) => /ANA/.test(r.name));
await conn.query('UPDATE job_seekers SET date_of_birth = ? WHERE id = ?', [anaDob.d, ana.id]);
check('age on the last day: 21 on Mar 31 (birthday), 20 on Mar 30', ageRow?.age === 21 && ageRow2?.age === 20, `${ageRow?.age} ${ageRow2?.age}`);

const pesoLink = (fmt, token = adminT, body = {}) => call('POST', `/admin/reports/peso/link?from=2001-03-01&to=2001-03-31&format=${fmt}`, token, body);
check('PESO report link: employer -> 403', (await pesoLink('xlsx', empT)).status === 403);
check('PESO report link: no login -> 401', (await pesoLink('xlsx', null)).status === 401);
check('PESO report link: unknown format -> 400', (await pesoLink('docx')).status === 400);
const signers = { prepared: { name: 'Juana Dela Cruz', position: 'Administrative Aide I' }, noted: { name: `Ana\u0007 ${'x'.repeat(200)}`, position: '' } };
const xl = await pesoLink('xlsx', adminT, signers);
const xlFile = await fetch(`${ROOT}${xl.data.url}`);
const xlBuf = Buffer.from(await xlFile.arrayBuffer());
check('Excel download: xlsx type, zip file, .xlsx name',
  xlFile.status === 200 && /spreadsheetml/.test(xlFile.headers.get('content-type')) && xlBuf.slice(0, 2).toString() === 'PK'
  && /filename="PESO-Reports-2001-03-01-to-2001-03-31\.xlsx"/.test(xlFile.headers.get('content-disposition') || ''), xlFile.headers.get('content-disposition'));
const parts = unzipText(xlBuf);
check('Excel has the workbook parts and 4 sheets', !!parts['[Content_Types].xml'] && !!parts['xl/workbook.xml'] && !!parts['xl/styles.xml']
  && ['sheet1', 'sheet2', 'sheet3', 'sheet4'].every((n) => !!parts[`xl/worksheets/${n}.xml`]) && !parts['xl/worksheets/sheet5.xml'], Object.keys(parts).join(','));
check('sheet names in PESO\'s order: Registered and Referred, Placed, Job Vacancies Solicited, LMI',
  /name="Registered and Referred".*name="Placed".*name="Job Vacancies Solicited".*name="LMI"/s.test(parts['xl/workbook.xml']));
const s1 = parts['xl/worksheets/sheet1.xml'];
check('sheet 1: PESO title, month, 12 column headings, Referred As/To', s1.includes('JOB APPLICANTS REGISTERED AND REFERRED') && s1.includes('For the Month of March 2001')
  && s1.includes('Names of Applicants') && s1.includes('Educational Qualification') && s1.includes('Referred As') && s1.includes('Referred To'));
check('sheet 1: names and both referral jobs', s1.includes('SANTOS, MARIA') && s1.includes(`REPORT TEST P1 ${stamp}`) && s1.includes(`REPORT TEST P2 ${stamp}`));
check('sheet 1: totals are SUM formulas (editable): registered 2, referred 3', /<f>SUM\(H\d+:H\d+\)<\/f><v>2<\/v>/.test(s1) && /<f>SUM\(I\d+:I\d+\)<\/f><v>3<\/v>/.test(s1));
const emptyXl = await fetch(`${ROOT}${(await call('POST', '/admin/reports/peso/link?from=1999-01-01&to=1999-01-31&format=xlsx', adminT, {})).data.url}`);
const emptyParts = unzipText(Buffer.from(await emptyXl.arrayBuffer()));
const e1 = emptyParts['xl/worksheets/sheet1.xml'] || '';
const e2 = emptyParts['xl/worksheets/sheet2.xml'] || '';
const e3 = emptyParts['xl/worksheets/sheet3.xml'] || '';
check('empty month: one row of "-" in every column (no sentence; PESO writes "-")',
  (e1.match(/>-<\/t>/g) || []).length >= 12 && (e2.match(/>-<\/t>/g) || []).length >= 7 && !/No job applicants/.test(e1 + e2));
check('empty month, Job Vacancies Solicited: a row of "-" in both parts, totals 0', (e3.match(/>-<\/t>/g) || []).length >= 12
  && (e3.match(/TOTAL VACANCIES/g) || []).length === 2 && !/<f>/.test(e3));
const emptyPdf = Buffer.from(await (await fetch(`${ROOT}${(await call('POST', '/admin/reports/peso/link?from=1999-01-01&to=1999-01-31&format=pdf', adminT, {})).data.url}`)).arrayBuffer()).toString('latin1');
check('empty month PDF: "-" cells, no sentence', emptyPdf.includes('(-) Tj') && !emptyPdf.includes('No job applicants'));
check('sheet 1: Prepared by name in capitals + position', s1.includes('Prepared by:') && s1.includes('JUANA DELA CRUZ') && s1.includes('Administrative Aide I'));
check('signature text cleaned: control character removed, at most 80 characters', !s1.includes('\u0007') && /<t xml:space="preserve">ANA X{76}<\/t>/.test(s1));
check('Folio landscape page setup (as PESO\'s file)', /paperSize="14" orientation="landscape"/.test(s1));
const s2 = parts['xl/worksheets/sheet2.xml'];
check('sheet 2: LAST REFERRED / PLACED / DATE and Maria\'s row', s2.includes('LAST REFERRED') && s2.includes('PLACED') && s2.includes('DATE') && s2.includes('03/20/2001') && /SANTOS, MARIA/.test(s2));
const s3 = parts['xl/worksheets/sheet3.xml'];
check('sheet 3: LOCAL and OVERSEAS JOB VACANCIES UPDATES, the month, PESO\'s 6 column headings', s3.includes('LOCAL JOB VACANCIES UPDATES')
  && s3.includes('OVERSEAS JOB VACANCIES UPDATES') && (s3.match(/For the Month of March 2001/g) || []).length === 2
  && ['NO.', 'NAME OF COMPANY/ESTABLISHMENT', 'VACANT POSITION/S', 'NUMBER OF VACANCIES', 'TOTAL NO. OF VACANCIES', 'WORK LOCATION'].every((h) => s3.includes(`>${h}<`)));
check('sheet 3: rows (positions, El Salvador City, Dubai)', s3.includes(`REPORT TEST P5 ${stamp}`) && s3.includes('EL SALVADOR CITY') && s3.includes('DUBAI, UAE'));
check('sheet 3: company totals and part totals are SUM formulas (editable)', /<f>SUM\(D\d+:D\d+\)<\/f>/.test(s3)
  && (s3.match(/TOTAL VACANCIES/g) || []).length === 2 && /<f>SUM\(E\d+:E\d+\)<\/f><v>6<\/v>/.test(s3));
check('sheet 3: Prepared by / Noted by, no seal picture', s3.includes('Prepared by:') && s3.includes('JUANA DELA CRUZ') && !/<drawing /.test(s3));
const m3 = [...s3.matchAll(/<mergeCell ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"\/>/g)].map((m) => [m[1], +m[2], m[3], +m[4]]);
check('sheet 3: no overlapping merged cells', m3.length >= 4 && !m3.some((a, i) => m3.some((b, j) => j > i && a[1] <= b[3] && b[1] <= a[3] && a[0] <= b[2] && b[0] <= a[2])));
const s4 = parts['xl/worksheets/sheet4.xml'];
check('sheet 4: LMI sections + LOCAL / OVERSEAS vacancies + empty analysis boxes + activities table', s4.includes('JOB VACANCIES SOLICITED')
  && s4.includes('>LOCAL<') && s4.includes('>OVERSEAS<') && s4.includes('Analysis A.') && s4.includes('ACTIVITIES/PROGRAMS IMPLEMENTED'));
const merges = [...s1.matchAll(/<mergeCell ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"\/>/g)].map((m) => [m[1], +m[2], m[3], +m[4]]);
const overlap = merges.some((a, i) => merges.some((b, j) => j > i && a[1] <= b[3] && b[1] <= a[3] && a[0] <= b[2] && b[0] <= a[2]));
check('no overlapping merged cells (Excel would refuse the file)', merges.length > 10 && !overlap);
const pdfLink = await pesoLink('pdf', adminT, signers);
const pdfFile = await fetch(`${ROOT}${pdfLink.data.url}`);
const pdfText = Buffer.from(await pdfFile.arrayBuffer()).toString('latin1');
check('PDF download: PESO layout, 4 pages, .pdf name', pdfFile.status === 200 && pdfText.startsWith('%PDF-1.4') && /\/Count 4 >>/.test(pdfText)
  && /filename="PESO-Reports-2001-03-01-to-2001-03-31\.pdf"/.test(pdfFile.headers.get('content-disposition') || ''));
check('PDF has the titles, the month, a name and the signer', pdfText.includes('(JOB APPLICANTS REGISTERED AND REFERRED)') && pdfText.includes('(JOB APPLICANTS PLACED)')
  && pdfText.includes('(LABOR MARKET INFORMATION UPDATES)') && pdfText.includes('(For the Month of March 2001)') && pdfText.includes('(SANTOS, MARIA') && pdfText.includes('(JUANA DELA CRUZ)'));
check('PDF: Job Vacancies Solicited page (LOCAL + OVERSEAS parts, Dubai row) and LMI local / overseas', pdfText.includes('(LOCAL JOB VACANCIES UPDATES)')
  && pdfText.includes('(OVERSEAS JOB VACANCIES UPDATES)') && pdfText.includes('(DUBAI, UAE)') && pdfText.includes('(TOTAL VACANCIES)')
  && pdfText.includes('(OVERSEAS)') && pdfText.includes('(50.00%)'));
check('Excel: the Province seal picture on sheets 1 and 2 (as in PESO files)', !!parts['xl/media/image1.jpeg'] && !!parts['xl/media/image2.jpeg']
  && /<drawing r:id="rId1"\/>/.test(s1) && !!parts['xl/drawings/drawing1.xml'] && !parts['xl/drawings/drawing3.xml']);
check('Excel: no extra notes (only what the PESO format has)', !Object.keys(parts).filter((k) => k.startsWith('xl/worksheets/sheet')).some((k) => /Note:|PESO-Link|to be written/.test(parts[k])));
check('PDF: blank answers show "-"', pdfText.includes('(-) Tj'));
check('PDF: the seal picture, no footer line, no notes', /\/Subtype \/Image .*\/Filter \/DCTDecode/.test(pdfText) && /\/Im1 Do/.test(pdfText)
  && !pdfText.includes('(PESO-Link MisOr - PESO') && !/\(Page \d of \d\)/.test(pdfText) && !pdfText.includes('(Note:'));
const pdfXref = Number(pdfText.match(/startxref\n(\d+)/)?.[1]);
check('PDF cross-reference table is where the file says', pdfText.slice(pdfXref, pdfXref + 4) === 'xref');
const noSig = await fetch(`${ROOT}${(await pesoLink('xlsx', adminT)).data.url}`);
check('no signer names: blank signature lines (download still works)', noSig.status === 200 && !unzipText(Buffer.from(await noSig.arrayBuffer()))['xl/worksheets/sheet1.xml'].includes('JUANA'));
const forgedPeso = jwt.sign({ by: employerUser, from: '2001-03-01', to: '2001-03-31', kind: 'peso', fmt: 'xlsx' }, reportKey, { audience: 'report-pdf', expiresIn: 60, algorithm: 'HS256' });
check('a PESO report code naming a non-admin account -> 403', (await fetch(`${ROOT}/api/admin/reports/file/${forgedPeso}`)).status === 403);

// ---- Download only the chosen reports (parts) ----
const partLink = (fmt, partsParam, body = signers) => call('POST', `/admin/reports/peso/link?from=2001-03-01&to=2001-03-31&format=${fmt}${partsParam === undefined ? '' : `&parts=${encodeURIComponent(partsParam)}`}`, adminT, body);
const getFile = async (link) => {
  const f = await fetch(`${ROOT}${link.data.url}`);
  return { status: f.status, name: (f.headers.get('content-disposition') || '').match(/filename="([^"]+)"/)?.[1], buf: Buffer.from(await f.arrayBuffer()) };
};
const sheetNames = (buf) => [...unzipText(buf)['xl/workbook.xml'].matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]);
const pdfPages = (buf) => Number(buf.toString('latin1').match(/\/Count (\d+) >>/)?.[1]);
const singles = [
  ['registered', 'Registered and Referred', 'Registered-and-Referred', '(JOB APPLICANTS REGISTERED AND REFERRED)'],
  ['placed', 'Placed', 'Placed', '(JOB APPLICANTS PLACED)'],
  ['vacancies', 'Job Vacancies Solicited', 'Job-Vacancies-Solicited', '(LOCAL JOB VACANCIES UPDATES)'],
  ['lmi', 'LMI', 'LMI', '(LABOR MARKET INFORMATION UPDATES)'],
];
const allTitles = singles.map((x) => x[3]);
for (const [key, sheet, fileLabel, pdfTitle] of singles) {
  const x = await getFile(await partLink('xlsx', key));
  const names = x.status === 200 ? sheetNames(x.buf) : [];
  check(`only ${key}: Excel has just the "${sheet}" sheet, file PESO-${fileLabel}-...xlsx`, x.status === 200 && names.length === 1 && names[0] === sheet
    && x.name === `PESO-${fileLabel}-2001-03-01-to-2001-03-31.xlsx` && !unzipText(x.buf)['xl/worksheets/sheet2.xml'], `${x.status} ${names} ${x.name}`);
  const p = await getFile(await partLink('pdf', key));
  const t = p.buf.toString('latin1');
  check(`only ${key}: PDF has just its own report, file PESO-${fileLabel}-...pdf`, p.status === 200 && t.startsWith('%PDF-1.4')
    && allTitles.every((tt) => t.includes(tt) === (tt === pdfTitle)) && p.name === `PESO-${fileLabel}-2001-03-01-to-2001-03-31.pdf`,
  `${p.status} ${p.name} pages ${pdfPages(p.buf)}`);
  const xref = Number(t.match(/startxref\n(\d+)/)?.[1]);
  check(`only ${key}: PDF cross-reference table in place, first page is not blank`, t.slice(xref, xref + 4) === 'xref' && /\/Count \d+ >>/.test(t)
    && (key === 'vacancies' || key === 'lmi' || /\/Im1 Do/.test(t)));
}
const placedOnly = unzipText((await getFile(await partLink('xlsx', 'placed'))).buf);
check('only Placed: it keeps the Province seal and the Prepared by name', !!placedOnly['xl/media/image1.jpeg'] && /<drawing r:id="rId1"\/>/.test(placedOnly['xl/worksheets/sheet1.xml'])
  && placedOnly['xl/worksheets/sheet1.xml'].includes('JUANA DELA CRUZ') && placedOnly['xl/worksheets/sheet1.xml'].includes('LAST REFERRED'));
check('only Placed: PDF is 1 page', pdfPages((await getFile(await partLink('pdf', 'placed'))).buf) === 1);
const mix = await getFile(await partLink('xlsx', 'lmi, Placed'));
check('two reports, written in any order and case: PESO\'s order (Placed, LMI), file name PESO-Reports-...', mix.status === 200
  && JSON.stringify(sheetNames(mix.buf)) === JSON.stringify(['Placed', 'LMI']) && mix.name === 'PESO-Reports-2001-03-01-to-2001-03-31.xlsx', `${sheetNames(mix.buf)} ${mix.name}`);
const mixPdf = (await getFile(await partLink('pdf', 'registered,vacancies'))).buf.toString('latin1');
check('two reports PDF: Registered and Referred before Job Vacancies Solicited, no Placed or LMI',
  mixPdf.indexOf('(JOB APPLICANTS REGISTERED AND REFERRED)') > 0 && mixPdf.indexOf('(LOCAL JOB VACANCIES UPDATES)') > mixPdf.indexOf('(JOB APPLICANTS REGISTERED AND REFERRED)')
  && !mixPdf.includes('(JOB APPLICANTS PLACED)') && !mixPdf.includes('(LABOR MARKET INFORMATION UPDATES)'));
const allNamed = await getFile(await partLink('xlsx', 'registered,placed,vacancies,lmi'));
check('all four named = the same as no list (4 sheets, PESO-Reports name)', sheetNames(allNamed.buf).length === 4
  && allNamed.name === 'PESO-Reports-2001-03-01-to-2001-03-31.xlsx');
check('duplicate name counted once', sheetNames((await getFile(await partLink('xlsx', 'placed,placed'))).buf).length === 1);
for (const [bad, why] of [['', 'empty'], [',', 'only commas'], ['placed,sprs', 'unknown name'], ['PLACED;LMI', 'wrong separator']]) {
  const r = await partLink('pdf', bad);
  check(`parts ${why} -> 400, no link`, r.status === 400 && r.data.code === 'BAD_PARTS' && !r.data.url, `${r.status} ${JSON.stringify(r.data)}`);
}
const twice = await call('POST', '/admin/reports/peso/link?from=2001-03-01&to=2001-03-31&format=pdf&parts=placed&parts=lmi', adminT, {});
check('parts given twice (a list) -> 400, not 500', twice.status === 400 && twice.data.code === 'BAD_PARTS', `${twice.status}`);
check('parts with a non-admin -> still 403', (await call('POST', '/admin/reports/peso/link?from=2001-03-01&to=2001-03-31&format=pdf&parts=placed', empT, {})).status === 403);
const adminUser = (await conn.query("SELECT id FROM users WHERE role = 'admin' AND account_status = 'active' ORDER BY id LIMIT 1"))[0][0].id;
const oldCode = jwt.sign({ by: adminUser, from: '2001-03-01', to: '2001-03-31', kind: 'peso', fmt: 'pdf' }, reportKey, { audience: 'report-pdf', expiresIn: 60, algorithm: 'HS256' });
const oldFile = await fetch(`${ROOT}/api/admin/reports/file/${oldCode}`);
check('a download code without parts (made before this option) -> all 4 reports', oldFile.status === 200 && pdfPages(Buffer.from(await oldFile.arrayBuffer())) === 4);
const badCode = jwt.sign({ by: adminUser, from: '2001-03-01', to: '2001-03-31', kind: 'peso', fmt: 'pdf', parts: [] }, reportKey, { audience: 'report-pdf', expiresIn: 60, algorithm: 'HS256' });
check('a download code with an empty parts list -> 400', (await fetch(`${ROOT}/api/admin/reports/file/${badCode}`)).status === 400);
const anyNote = [];
for (const [key] of singles) {
  const u = unzipText((await getFile(await partLink('xlsx', key))).buf);
  if (Object.keys(u).filter((k) => k.startsWith('xl/worksheets/sheet')).some((k) => /Note:|PESO-Link|to be written/.test(u[k]))) anyNote.push(key);
}
check('single-report Excel files: no extra notes', anyNote.length === 0, anyNote.join(','));

// ---- Local / overseas rule (services/workLocation.js) ----
const { workLocationKind, OVERSEAS_WORDS, words } = require(path.join(backendDir, 'services', 'workLocation.js'));
const places = require(path.join(backendDir, 'services', 'nsrpPlaceNames.json'));
// Work locations as PESO wrote them in its own Job Vacancies Solicited file (January to October 2025)
const pesoOverseas = ['UAE', 'Dubai, UAE', 'Qatar', 'Germany', 'Canada', 'London', 'Al Jubail, Kingdom of Saudi Arabia', 'OVERSEAS'];
const pesoLocal = ['Claveria', 'Cagayan de Oro', 'Cagayan de Oro City', 'CdO City', 'Del Monte Bugo, CDO', 'Amoros, El Salvador City', 'El Salvador City',
  'El Salvador, Opol, Alubijid', 'Northern Mindanao', 'Villanueva, Gingoog and Camiguin', 'Upper Puerto, CdO City', 'Manolo Fortich Bukidnon',
  'Iligan', 'Surigao/Butuan/Agusan Area', 'Cebu, Samal, Butuan and Ozamis City', 'Davao City', 'Iloilo City', 'Legaspi/Daraga', 'Gensan', 'SM Uptown',
  'Brgy. Tambobong-\nBalacanas, Villanueva,', 'Initao (1), CDO (2)', 'Kinawe/Libertad', 'Clark', 'Basco', 'Siargao'];
check('PESO\'s own overseas work locations -> overseas', pesoOverseas.every((l) => workLocationKind(l) === 'overseas'), pesoOverseas.filter((l) => workLocationKind(l) !== 'overseas').join(' | '));
check('PESO\'s own local work locations -> local', pesoLocal.every((l) => workLocationKind(l) === 'local'), pesoLocal.filter((l) => workLocationKind(l) !== 'local').join(' | '));
const kinds = { 'El Salvador': 'local', 'Mexico, Pampanga': 'local', 'Jordan, Guimaras': 'local', 'Valencia City, Bukidnon': 'local', 'Makati, Philippines': 'local',
  '': 'local', '   ': 'local', 'Brgy.Carmen, CDO': 'local', 'San Jose, California, United States': 'overseas', 'U.S.A.': 'overseas', 'u.k.': 'overseas',
  'Dubai, United Arab Emirates': 'overseas', 'Riyadh': 'overseas', "Côte d'Ivoire": 'overseas', 'Hong Kong': 'overseas', 'Valencia, Spain': 'overseas',
  'Abroad': 'overseas', 'Taipei, Taiwan': 'overseas', 'Kuwait': 'overseas',
  // regions abroad as job posts write them; "Mall of Asia" and "Davao Gulf" stay local
  'Korea': 'overseas', 'Middle East': 'overseas', 'Europe': 'overseas', 'Cardiff, Wales': 'overseas', 'GCC countries': 'overseas',
  'SM Mall of Asia, Pasay City': 'local', 'Mall of Asia': 'local', 'Davao Gulf': 'local', 'Laguindingan International Airport': 'local' };
const wrongKinds = Object.entries(kinds).filter(([l, k]) => workLocationKind(l) !== k);
check('local / overseas edge cases (El Salvador, Mexico Pampanga, San Jose California, U.S.A., blank ...)', !wrongKinds.length, JSON.stringify(wrongKinds));
const allPh = [...places.provinces, ...places.cities, ...places.municipalities, ...places.barangays].map(words);
check('no overseas short form or city is also a Philippine place name (incl. barangays)', !OVERSEAS_WORDS.some((w) => allPh.some((n) => n.includes(words(w)))),
  OVERSEAS_WORDS.filter((w) => allPh.some((n) => n.includes(words(w)))).join());
const fs = require('fs');
const appCountries = fs.readFileSync(path.join(backendDir, '..', 'frontend', 'src', 'constants', 'countries.ts'), 'utf8').split('COUNTRIES')[1].match(/'[^']+'|"[^"]+"/g).map((x) => x.slice(1, -1));
check('backend country list = the app\'s NSRP country list', JSON.stringify(require(path.join(backendDir, 'services', 'countryNames.json')).countries) === JSON.stringify(appCountries));

// A body that is not a JSON object is the sender's problem: 400, not "Internal server error"
for (const raw of ['"x"', '{bad json']) {
  const r = await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: raw });
  const j = await r.json().catch(() => ({}));
  check(`unreadable request body ${raw} -> 400 BAD_REQUEST_BODY`, r.status === 400 && j.code === 'BAD_REQUEST_BODY', `${r.status} ${JSON.stringify(j)}`);
}

// A non-number id in the address: "not found", not "Internal server error"
for (const [m, p] of [['PUT', '/notifications/abc/read'], ['DELETE', '/job-seeker/skills/abc']]) {
  const r = await call(m, p, mariaT);
  check(`${m} ${p} -> 404 (not 500)`, r.status === 404, `${r.status} ${JSON.stringify(r.data)}`);
}

// A real number id is accepted: tapping one alert marks it read
{
  const [[maria]] = await conn.query("SELECT id FROM users WHERE email = 'maria.santos@example.com'");
  const [ins] = await conn.query("INSERT INTO notifications (user_id, title, message) VALUES (?, 'Test alert', 'Test alert')", [maria.id]);
  const r = await call('PUT', `/notifications/${ins.insertId}/read`, mariaT);
  const [[row]] = await conn.query('SELECT is_read FROM notifications WHERE id = ?', [ins.insertId]);
  check('mark one alert read -> 200 and saved as read', r.status === 200 && !!row.is_read, `${r.status} is_read=${row.is_read}`);
  const d = await call('DELETE', '/job-seeker/skills/999999', mariaT);
  check('remove skill with a number id is accepted -> 200', d.status === 200, `${d.status} ${JSON.stringify(d.data)}`);
}

// Values of the wrong kind (a number, true, a list ...) or odd query strings: a clear 400/401 or a normal answer,
// never "Internal server error" and never saved as odd text
{
  const r1 = await call('GET', '/jobs?job_type=a&job_type=b', mariaT);
  check('job search with a repeated filter -> 200 (not 500)', r1.status === 200, `${r1.status}`);
  const r2 = await call('GET', '/admin/job-seekers/1/nsrp-forms?offset=99999999999999999999', adminT);
  check('form photos with a huge offset -> 200, no photos', r2.status === 200 && Array.isArray(r2.data?.forms) && !r2.data.forms.length, `${r2.status}`);
  for (const pw of [12345, true, ['x']]) {
    const r = await call('POST', '/auth/login', null, { email: 'maria.santos@example.com', password: pw });
    check(`sign-in with password ${JSON.stringify(pw)} -> 401 like a wrong password`, r.status === 401, `${r.status} ${JSON.stringify(r.data)}`);
  }
  const [[emp1]] = await conn.query("SELECT e.id, e.company_name FROM employers e JOIN users u ON u.id = e.user_id WHERE u.email = 'hr@techcorp.ph'");
  const odd = [
    ['PUT', `/admin/employers/${emp1.id}`, adminT, { company_name: null }, 'Company name cannot be blank'],
    ['PUT', `/admin/employers/${emp1.id}`, adminT, { company_name: true }, 'Company name must be text'],
    ['POST', '/employer/profile', empT, { company_name: 12345 }, 'Company name must be text'],
    ['POST', '/admin/employers', adminT, { email: 'odd.kind@example.com', password: 'Test@123', company_name: ['x'] }, 'Company name must be text'],
    ['POST', '/employer/jobs', empT, { job_title: true, job_description: 'd', location: 'Cagayan de Oro City', job_type: 'Full-time', vacancies: 1 }, 'Job title must be text'],
    ['POST', '/employer/jobs', empT, { job_title: 'T', job_description: 'd', location: 'Cagayan de Oro City', job_type: 'Full-time', vacancies: [5] }, 'Vacancies and salary must be numbers'],
  ];
  for (const [m, p, t, body, msg] of odd) {
    const r = await call(m, p, t, body);
    check(`${m} ${p} ${JSON.stringify(body).slice(0, 60)} -> 400 "${msg}"`, r.status === 400 && r.data?.error === msg, `${r.status} ${JSON.stringify(r.data)}`);
  }
  const [[emp1After]] = await conn.query('SELECT company_name FROM employers WHERE id = ?', [emp1.id]);
  check('company name unchanged after the refused values', emp1After.company_name === emp1.company_name, emp1After.company_name);
}

// Answers longer than the database column (or numbers larger than it holds): a 400 naming the field,
// not a generic "Failed to ..." 500, and nothing saved
const L = (n) => 'Z'.repeat(n);
const [[coBefore]] = await conn.query("SELECT company_name, contact_person FROM employers e JOIN users u ON u.id = e.user_id WHERE u.email = 'hr@techcorp.ph'");
const [[jobsBefore]] = await conn.query('SELECT COUNT(*) AS n FROM job_posts');
const limitCases = [
  ['job post location 300', 'POST', '/employer/jobs', empT, { job_title: 'Limit', job_description: 'd', job_type: 'full-time', vacancies: 1, location: L(300) }, 'Location must be 255'],
  ['job post application email 300', 'POST', '/employer/jobs', empT, { job_title: 'Limit', job_description: 'd', job_type: 'full-time', vacancies: 1, application_email: `${L(290)}@x.com` }, 'Application email must be 255'],
  ['job post vacancies 3,000,000,000', 'POST', '/employer/jobs', empT, { job_title: 'Limit', job_description: 'd', job_type: 'full-time', vacancies: 3000000000 }, 'vacancies is too large'],
  ['job post salary 1,000,000,000,000', 'POST', '/employer/jobs', empT, { job_title: 'Limit', job_description: 'd', job_type: 'full-time', vacancies: 1, salary_min: 1e12, salary_max: 2e12 }, 'Salary must be'],
  ['employer profile company name 300', 'POST', '/employer/profile', empT, { company_name: L(300) }, 'Company name is too long'],
  ['employer profile contact person 300', 'POST', '/employer/profile', empT, { company_name: coBefore.company_name, contact_person: L(300) }, 'Contact person is too long'],
  ['admin Create Employer company name 300', 'POST', '/admin/employers', adminT, { company_name: L(300), email: 'too.long.co@example.com', password: 'Test@123', contact_person: 'A', contact_number: '09171234567' }, 'Company name is too long'],
  ['register email 300', 'POST', '/auth/register', null, { role: 'job_seeker', email: `${L(290)}@x.com`, password: 'Test@123', profile: { first_name: 'A', last_name: 'B' } }, 'Email address is too long'],
];
for (const [name, method, p, token, body, expect] of limitCases) {
  const r = await call(method, p, token, body);
  check(`too long / too large: ${name} -> 400 with the field named`, r.status === 400 && String(r.data?.error).includes(expect), `${r.status} ${JSON.stringify(r.data)}`);
}
const [[coAfter]] = await conn.query("SELECT company_name, contact_person FROM employers e JOIN users u ON u.id = e.user_id WHERE u.email = 'hr@techcorp.ph'");
const [[jobsAfter]] = await conn.query('SELECT COUNT(*) AS n FROM job_posts');
const [[longUsers]] = await conn.query("SELECT COUNT(*) AS n FROM users WHERE email = 'too.long.co@example.com' OR email LIKE 'ZZZZZZZZZZ%'");
check('too long / too large: nothing saved (company, job posts, accounts unchanged)',
  JSON.stringify(coAfter) === JSON.stringify(coBefore) && jobsAfter.n === jobsBefore.n && longUsers.n === 0);

// The same request sent several times at the same moment (double tap / double click): one change, one alert
{
  const tag = Date.now().toString(36).toUpperCase();
  const many = (n, fn) => Promise.all(Array.from({ length: n }, fn));
  const codes = (rs) => rs.map((r) => r.status).sort().join(' ');
  const alerts = async (email, title, like = '%') => (await conn.query(
    'SELECT COUNT(*) AS n FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.email = ? AND n.title = ? AND n.message LIKE ?', [email, title, like]))[0][0].n;

  const seekerEmail = `race.${tag}@example.com`.toLowerCase();
  const reg = await many(6, () => call('POST', '/auth/register', null, { email: seekerEmail, password: 'Test@123', first_name: 'Race', last_name: 'Check', role: 'job_seeker' }));
  check('same sign-up x6 at once -> one 201, the rest 409 "Email already registered"', codes(reg) === '201 409 409 409 409 409' && reg.filter((r) => r.status === 409).every((r) => r.data?.error === 'Email already registered'), codes(reg));
  const empEmail = `race.emp.${tag}@example.com`.toLowerCase();
  const ce = await many(5, () => call('POST', '/admin/employers', adminT, { email: empEmail, password: 'Test@123', company_name: `Race Co ${tag}` }));
  check('same Create Employer x5 at once -> one 201, the rest 409', codes(ce) === '201 409 409 409 409', codes(ce));
  const [[{ n: raceUsers }]] = await conn.query('SELECT COUNT(*) AS n FROM users WHERE email IN (?, ?)', [seekerEmail, empEmail]);
  check('...and exactly one account each', raceUsers === 2, String(raceUsers));

  const raceT = await login(empEmail, 'Test@123');
  const post = async (title) => (await call('POST', '/employer/jobs', raceT, { job_title: title, job_description: 'Race check', location: 'Cagayan de Oro City', job_type: 'full-time', vacancies: 1 })).data?.job_id;
  const jobA = await post(`Race Hire ${tag}`);
  const jobB = await post(`Race Close ${tag}`);
  const appA = await call('POST', '/applications', mariaT, { job_post_id: jobA, cover_letter: 'x' });
  const appB = await call('POST', '/applications', mariaT, { job_post_id: jobB, cover_letter: 'x' });
  const appAId = appA.data?.application_id;
  check('race setup: Maria applied to both new posts', !!appAId && !!appB.data?.application_id, `${appA.status} ${JSON.stringify(appA.data)} / ${appB.status}`);
  await many(5, () => call('PUT', `/employer/applications/${appAId}/status`, raceT, { status: 'hired' }));
  check('Hired x5 at once -> one "You are Hired" alert', await alerts('maria.santos@example.com', 'Congratulations! You are Hired', `%Race Hire ${tag}%`) === 1);
  const [[{ n: hireRows }]] = await conn.query("SELECT COUNT(*) AS n FROM application_status_history WHERE application_id = ? AND new_status = 'hired'", [appAId]);
  check('...and one history entry', hireRows === 1, String(hireRows));
  const cl = await many(5, () => call('PUT', `/employer/jobs/${jobB}/close`, raceT));
  check('close x5 at once -> one 200, the rest 400 "already closed"', codes(cl) === '200 400 400 400 400', codes(cl));
  check('...and one "Application Closed" alert', await alerts('maria.santos@example.com', 'Application Closed', `%Race Close ${tag}%`) === 1);

  const [[raceEmp]] = await conn.query('SELECT e.id FROM employers e JOIN users u ON u.id = e.user_id WHERE u.email = ?', [empEmail]);
  await many(5, () => call('PUT', `/admin/employers/${raceEmp.id}/deactivate`, adminT));
  await many(5, () => call('PUT', `/admin/employers/${raceEmp.id}/reactivate`, adminT));
  check('deactivate x5 + reactivate x5 at once -> one alert each',
    await alerts(empEmail, 'Account Deactivated') === 1 && await alerts(empEmail, 'Account Reactivated') === 1);
  const again = await call('PUT', `/admin/employers/${raceEmp.id}/reactivate`, adminT);
  check('reactivate an active employer again -> "already active", no new alert',
    again.status === 200 && /already active/.test(again.data?.message) && await alerts(empEmail, 'Account Reactivated') === 1);
  const ap = await call('PUT', `/admin/employers/${raceEmp.id}/approve`, adminT);
  check('approve an approved employer -> "already approved", no alert',
    ap.status === 200 && /already approved/.test(ap.data?.message) && await alerts(empEmail, 'Account Approved') === 0);
  const rj = await call('PUT', `/admin/employers/${raceEmp.id}/reject`, adminT);
  const [[afterRj]] = await conn.query('SELECT e.approval_status, u.account_status FROM employers e JOIN users u ON u.id = e.user_id WHERE e.id = ?', [raceEmp.id]);
  check('reject an approved employer -> 400 (use Deactivate), still approved and active',
    rj.status === 400 && /Deactivate/.test(rj.data?.error) && afterRj.approval_status === 'approved' && afterRj.account_status === 'active',
    `${rj.status} ${JSON.stringify(rj.data)} ${JSON.stringify(afterRj)}`);
}

await conn.end();
console.log(`\nReports: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
