// End-to-end checks: PESO Admin report (temporary format, DOLE SPRS "Public Employment Services through PESO").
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
const report = (token, from, to) => call('GET', `/admin/reports/sprs?from=${from}&to=${to}`, token);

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
check('missing dates -> 400', (await call('GET', '/admin/reports/sprs', adminT)).status === 400);
check('end before start -> 400', (await report(adminT, '2001-03-31', '2001-03-01')).status === 400);
check('not a real date (Feb 30) -> 400', (await report(adminT, '2001-02-30', '2001-03-01')).status === 400);
check('more than 366 days -> 400', (await report(adminT, '2000-01-01', '2001-03-31')).status === 400);
const empty = await report(adminT, '1999-01-01', '1999-01-31');
check('a period with no records: all zero, rate shown as none',
  empty.status === 200 && empty.data.public_employment_services.job_applicants_registered.total === 0
  && empty.data.public_employment_services.job_applicants_referred.total === 0
  && empty.data.public_employment_services.placement_rate === null, JSON.stringify(empty.data));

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
const post = async (title, vacancies) => (await call('POST', '/employer/jobs', empT, {
  job_title: title, job_description: 'Report test post.', job_type: 'full-time', location: 'Cagayan de Oro City', vacancies,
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

// Referrals (PESO-verified Maria and Ana apply), dates moved through the status history.
const apply = async (token, jobId) => (await call('POST', '/applications', token, { job_post_id: jobId })).data;
const m1 = await apply(mariaT, pid(p1));
const a1 = await apply(anaT, pid(p1));
const a2 = await apply(anaT, pid(p2));
const appId = (r) => r?.application?.id || r?.application_id || r?.id;
check('3 test applications made (all PESO-referred)', !!appId(m1) && !!appId(a1) && !!appId(a2), JSON.stringify(m1));
const moveHistory = async (applicationId, type, newStatus, phTime) => conn.query(
  `UPDATE application_status_history SET changed_at = FROM_UNIXTIME(?)
   WHERE application_id = ? AND status_type = ? AND new_status = ?`, [ph(phTime), applicationId, type, newStatus]);
await moveHistory(appId(m1), 'referral', 'peso_referred', '2001-03-05 10:00'); // in
await moveHistory(appId(a1), 'referral', 'peso_referred', '2001-03-06 10:00'); // in
await moveHistory(appId(a2), 'referral', 'peso_referred', '2001-04-01 00:00'); // out (first minute of April)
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

console.log('\n=== March 2001 report ===');
const countRows = async () => (await conn.query(
  `SELECT (SELECT COUNT(*) FROM users) u, (SELECT COUNT(*) FROM job_applications) a,
          (SELECT COUNT(*) FROM application_status_history) h, (SELECT COUNT(*) FROM notifications) n,
          (SELECT COUNT(*) FROM job_posts) p`))[0][0];
const before = await countRows();
const mar = await report(adminT, '2001-03-01', '2001-03-31');
const after = await countRows();
check('report answers 200', mar.status === 200, JSON.stringify(mar.data));
const pes = mar.data.public_employment_services;
check('period label "March 1-31, 2001"', mar.data.period.label === 'March 1-31, 2001', mar.data.period.label);
check('marked as the temporary format', mar.data.format === 'temporary');
check('vacancies solicited: 3 (P1 only; April post and draft left out)', pes.job_vacancies_solicited.total === 3 && pes.job_vacancies_solicited.job_posts === 1, JSON.stringify(pes.job_vacancies_solicited));
check('registered: 2 (A at 12:30 AM on Mar 1, C at 11:59 PM on Mar 31)', pes.job_applicants_registered.total === 2, JSON.stringify(pes.job_applicants_registered));
check('registered female: 1 (A)', pes.job_applicants_registered.female === 1);
check('registered with Sex not given yet: 1 (C)', pes.job_applicants_registered.sex_not_given === 1, JSON.stringify(pes.job_applicants_registered));
check('referred: 2 people (Maria, Ana)', pes.job_applicants_referred.total === 2, JSON.stringify(pes.job_applicants_referred));
check('referred female: 1 (Maria)', pes.job_applicants_referred.female === 1);
check('referral entries in March: 2 (the April entry is out even though applied_at says March)', pes.job_applicants_referred.referral_entries === 2);
check('referred for placement = referred', pes.referred_for_placement.total === 2 && pes.referred_for_placement.female === 1);
check('referred for training: not recorded (null)', pes.referred_for_training === null);
check('placed: 1 (Maria still Hired; Ana moved back; Ana P2 hired in April)', pes.job_applicants_placed.total === 1, JSON.stringify(pes.job_applicants_placed));
check('placed female: 1', pes.job_applicants_placed.female === 1);
check('placed by sector: not recorded (null)', pes.placed_by_sector === null);
check('placement rate: 1 / 2 = 50%', pes.placement_rate === 50, String(pes.placement_rate));
const act = mar.data.peso_link_activity;
check('NSRP profiles verified in March: 1', act.nsrp_profiles_verified === 1, JSON.stringify(act));
check('NSRP pages scanned in March: 1, confirmed 1', act.nsrp_pages_scanned === 1 && act.nsrp_pages_confirmed === 1);
const stats = (await call('GET', '/admin/stats', adminT)).data;
check('active job posts = the Admin Home count', act.active_job_posts === stats.active_jobs, `${act.active_job_posts} vs ${stats.active_jobs}`);
const [[emp]] = await conn.query("SELECT COUNT(*) n FROM employers e JOIN users u ON u.id = e.user_id WHERE e.approval_status = 'approved' AND u.account_status = 'active'");
check('active employers = approved and active', act.active_employers === Number(emp.n));
check('the report changes nothing (users, applications, history, alerts, posts)', JSON.stringify(before) === JSON.stringify(after), `${JSON.stringify(before)} ${JSON.stringify(after)}`);
check('notes include the rate note and the other-programs note',
  mar.data.notes.some((n) => /different people/.test(n)) && mar.data.notes.some((n) => /outside PESO-Link/.test(n)));

console.log('\n=== Other periods ===');
const apr1 = (await report(adminT, '2001-04-01', '2001-04-01')).data.public_employment_services;
check('April 1 only: D registered, Ana referred (entry at 12:00 AM)', apr1.job_applicants_registered.total === 1 && apr1.job_applicants_referred.total === 1, JSON.stringify(apr1));
const apr = (await report(adminT, '2001-04-01', '2001-04-30')).data.public_employment_services;
check('April: Ana placed (P2), vacancies 4 (P2)', apr.job_applicants_placed.total === 1 && apr.job_applicants_placed.female === 0 && apr.job_vacancies_solicited.total === 4, JSON.stringify(apr));
check('April placement rate: 1 / 1 = 100%', apr.placement_rate === 100);
const feb28 = (await report(adminT, '2001-02-28', '2001-02-28')).data.public_employment_services;
check('Feb 28: B registered (11:30 PM, Philippine time)', feb28.job_applicants_registered.total === 1 && feb28.job_applicants_registered.female === 1 && feb28.job_applicants_registered.sex_not_given === 0);
const lastDay = (await report(adminT, '2001-03-31', '2001-03-31')).data.public_employment_services;
check('Mar 31 only: C registered at 11:59 PM (Sex not given)', lastDay.job_applicants_registered.total === 1 && lastDay.job_applicants_registered.female === 0 && lastDay.job_applicants_registered.sex_not_given === 1);
const hiredOnly = (await report(adminT, '2001-03-20', '2001-03-20')).data.public_employment_services;
check('placed but not referred in the same period: rate is null when referred is 0', hiredOnly.job_applicants_placed.total === 1 && hiredOnly.job_applicants_referred.total === 0 && hiredOnly.placement_rate === null, JSON.stringify(hiredOnly));

console.log('\n=== Report PDF ===');
const ROOT = BASE.replace(/\/api$/, '');
const link = await call('POST', '/admin/reports/sprs/pdf-link?from=2001-03-01&to=2001-03-31', adminT);
check('PESO Admin gets a download link (2 minutes)', link.status === 200 && /^\/api\/admin\/reports\/file\//.test(link.data?.url) && link.data.expires_in === 120, JSON.stringify(link.data));
check('employer cannot get a report link -> 403', (await call('POST', '/admin/reports/sprs/pdf-link?from=2001-03-01&to=2001-03-31', empT)).status === 403);
check('job seeker cannot get a report link -> 403', (await call('POST', '/admin/reports/sprs/pdf-link?from=2001-03-01&to=2001-03-31', mariaT)).status === 403);
check('no login -> 401', (await call('POST', '/admin/reports/sprs/pdf-link?from=2001-03-01&to=2001-03-31')).status === 401);
check('bad period -> 400 (no link)', (await call('POST', '/admin/reports/sprs/pdf-link?from=2001-03-31&to=2001-03-01', adminT)).status === 400);
const file = await fetch(ROOT + link.data.url);
const bytes = Buffer.from(await file.arrayBuffer());
const text = bytes.toString('latin1');
check('the link downloads a PDF without a login header', file.status === 200 && file.headers.get('content-type') === 'application/pdf' && text.startsWith('%PDF-1.4'), `${file.status} ${file.headers.get('content-type')}`);
check('file name names the period', /filename="PESO-Link-Report-2001-03-01-to-2001-03-31\.pdf"/.test(file.headers.get('content-disposition') || ''), file.headers.get('content-disposition'));
check('the PDF ends properly (%%EOF) and has one page', /%%EOF\s*$/.test(text) && /\/Count 1 >>/.test(text));
check('the PDF has the SPRS title, the period and the PESO', text.includes('(PESO STATISTICAL PERFORMANCE REPORTING SYSTEM)') && text.includes('(Period covered: March 1-31, 2001)') && text.includes('(Misamis Oriental)'));
check('the PDF has the rows and the numbers (placement rate 50.0%)', text.includes('(Number of Job applicants placed)') && text.includes('(50.0%)') && text.includes('(Job applicants referred for training)'));
check('the PDF says how many have not given their sex yet', /1 has not given/.test(text) && /sex yet/.test(text));
check('the PDF has the signature lines', text.includes('(Prepared by:)') && text.includes('(Certified correct by:)'));
check('the PDF has no names (totals only)', !/MARIA|ANA BAUTISTA|SANTOS|Report[a-d]/i.test(text));
const xref = Number(text.match(/startxref\n(\d+)/)?.[1]);
check('the cross-reference table is where the file says', text.slice(xref, xref + 4) === 'xref');
check('a broken code -> 401 with a plain message', (await fetch(`${ROOT}/api/admin/reports/file/not-a-code`)).status === 401);
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const reportKey = crypto.createHmac('sha256', String(process.env.JWT_SECRET)).update('report-pdf-download').digest();
const expired = jwt.sign({ by: 1, from: '2001-03-01', to: '2001-03-31' }, reportKey, { audience: 'report-pdf', expiresIn: -10, algorithm: 'HS256' });
check('an expired code -> 401', (await fetch(`${ROOT}/api/admin/reports/file/${expired}`)).status === 401);
check('a login token cannot be used as a report code -> 401', (await fetch(`${ROOT}/api/admin/reports/file/${adminT}`)).status === 401);
const nsrpLink = (await call('POST', `/nsrp-pdf/link/${maria.id}`, adminT)).data?.url;
const nsrpCode = nsrpLink?.split('/').pop();
check('an NSRP download code cannot open a report -> 401', !!nsrpCode && (await fetch(`${ROOT}/api/admin/reports/file/${nsrpCode}`)).status === 401);
const reportCode = link.data.url.split('/').pop();
check('a report code cannot open an NSRP form', (await fetch(`${ROOT}/api/nsrp-pdf/file/${reportCode}`)).status === 401);
const employerUser = (await conn.query("SELECT id FROM users WHERE email = 'hr@techcorp.ph'"))[0][0].id;
const forged = jwt.sign({ by: employerUser, from: '2001-03-01', to: '2001-03-31' }, reportKey, { audience: 'report-pdf', expiresIn: 60, algorithm: 'HS256' });
check('a code naming a non-admin account -> 403', (await fetch(`${ROOT}/api/admin/reports/file/${forged}`)).status === 403);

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
check('list: A and C (registered) + Maria and Ana (referred) = 4 rows', rr.rows.length === 4, JSON.stringify(rr.rows.map((r) => r.name)));
const rowOf = (re) => rr.rows.find((r) => re.test(r.name));
const rowA = rowOf(/REPORTA/);
check('name as SURNAME, FIRST (PESO\'s format)', rowA?.name === 'TEST, REPORTA', rowA?.name);
check('A: registered, not referred, Sex F', rowA?.registered === true && rowA.referred_as.length === 0 && rowA.sex === 'F');
check('C: Sex blank (not given yet), age blank (no date of birth)', rowOf(/REPORTC/)?.sex === '' && rowOf(/REPORTC/)?.age === null);
const rowM = rowOf(/^SANTOS, MARIA/);
check('Maria: referred (not registered in March) as P1 to TECHCORP',
  rowM?.registered === false && rowM.referred_as[0] === `REPORT TEST P1 ${stamp}` && /TECHCORP/.test(rowM.referred_to[0]), JSON.stringify(rowM));
check('Ana: only the March referral (the April one is left out)', rowOf(/ANA/)?.referred_as.length === 1);
check('summary registered: 2 (female 1, male 0, not given 1)',
  JSON.stringify(rr.summary.registered) === JSON.stringify({ male: 0, female: 1, not_given: 1, total: 2 }), JSON.stringify(rr.summary.registered));
check('summary referred: 2 people (female 1 Maria, male 1 Ana)',
  JSON.stringify(rr.summary.referred) === JSON.stringify({ male: 1, female: 1, not_given: 0, total: 2 }), JSON.stringify(rr.summary.referred));
check('same counts as the SPRS report', rr.summary.registered.total === pes.job_applicants_registered.total && rr.summary.referred.total === pes.job_applicants_referred.total);
const pl = pm.data.placed;
check('placed: Maria only (still Hired); Ana moved back is not placed', pl.rows.length === 1 && /^SANTOS, MARIA/.test(pl.rows[0].name), JSON.stringify(pl.rows));
check('placed row: As/To = the job and company, date 03/20/2001 (Hired date, PH time)',
  pl.rows[0]?.placed_as === `REPORT TEST P1 ${stamp}` && /TECHCORP/.test(pl.rows[0].placed_to) && pl.rows[0].date === '03/20/2001', JSON.stringify(pl.rows[0]));
check('placed row: Last Referred filled (the application was PESO-Referred)', pl.rows[0]?.last_referred_as === pl.rows[0]?.placed_as);
check('placed summary: female 1, total 1 (= SPRS placed)', pl.summary.female === 1 && pl.summary.total === 1 && pl.summary.total === pes.job_applicants_placed.total);
const aprPeso = (await peso(adminT, '2001-04-01', '2001-04-30')).data;
check('April: Ana placed (P2), date 04/03/2001', aprPeso.placed.rows.length === 1 && /ANA/.test(aprPeso.placed.rows[0].name) && aprPeso.placed.rows[0].date === '04/03/2001');
const lmi = pm.data.lmi;
check('LMI registered: 2, female 50.00%, male 0%', lmi.registered.total === 2 && lmi.registered.female_percent === 50 && lmi.registered.male_percent === 0, JSON.stringify(lmi.registered));
check('LMI age groups: 6 PSA groups + Not given 2 (no dates of birth)', lmi.age_groups.length === 7 && lmi.age_groups[6].label === 'Not given' && lmi.age_groups[6].total === 2, JSON.stringify(lmi.age_groups));
check('LMI vacancies solicited: 3 from 1 post', lmi.vacancies_solicited.total === 3 && lmi.vacancies_solicited.job_posts === 1);
check('LMI placed out of referred: 1 / 2 = 50%', lmi.referred === 2 && lmi.placed === 1 && lmi.placed_percent_of_referred === 50);
const emptyPeso = (await peso(adminT, '1999-01-01', '1999-01-31')).data;
check('empty period: no rows, zero totals, percent none', emptyPeso.registered_referred.rows.length === 0 && emptyPeso.placed.rows.length === 0 && emptyPeso.lmi.placed_percent_of_referred === null);

// Age: counted on the last day of the period
await conn.query("UPDATE job_seekers SET date_of_birth = '1980-03-31' WHERE id = ?", [regs[0].id]);
const ageRow = (await peso(adminT, '2001-03-01', '2001-03-31')).data.registered_referred.rows.find((r) => /REPORTA/.test(r.name));
const ageRow2 = (await peso(adminT, '2001-03-01', '2001-03-30')).data.registered_referred.rows.find((r) => /REPORTA/.test(r.name));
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
check('Excel has the workbook parts and 3 sheets', !!parts['[Content_Types].xml'] && !!parts['xl/workbook.xml'] && !!parts['xl/styles.xml']
  && ['sheet1', 'sheet2', 'sheet3'].every((n) => !!parts[`xl/worksheets/${n}.xml`]), Object.keys(parts).join(','));
check('sheet names: Registered and Referred, Placed, LMI', /name="Registered and Referred"/.test(parts['xl/workbook.xml']) && /name="Placed"/.test(parts['xl/workbook.xml']) && /name="LMI"/.test(parts['xl/workbook.xml']));
const s1 = parts['xl/worksheets/sheet1.xml'];
check('sheet 1: PESO title, month, 12 column headings, Referred As/To', s1.includes('JOB APPLICANTS REGISTERED AND REFERRED') && s1.includes('For the Month of March 2001')
  && s1.includes('Names of Applicants') && s1.includes('Educational Qualification') && s1.includes('Referred As') && s1.includes('Referred To'));
check('sheet 1: names and the referral job', s1.includes('TEST, REPORTA') && s1.includes(`REPORT TEST P1 ${stamp}`));
const rowC = (s1.match(/<row [^>]*>(?:(?!<\/row>).)*TEST, REPORTC(?:(?!<\/row>).)*<\/row>/) || [''])[0];
check('blank answers show "-" (as PESO writes them): C has no address, skills, age, sex and more', (rowC.match(/>-<\/t>/g) || []).length >= 8, rowC.slice(0, 300));
check('sheet 1: totals are SUM formulas (editable)', /<f>SUM\(H\d+:H\d+\)<\/f><v>2<\/v>/.test(s1) && /<f>SUM\(I\d+:I\d+\)<\/f><v>2<\/v>/.test(s1));
check('sheet 1: Prepared by name in capitals + position', s1.includes('Prepared by:') && s1.includes('JUANA DELA CRUZ') && s1.includes('Administrative Aide I'));
check('signature text cleaned: control character removed, at most 80 characters', !s1.includes('\u0007') && /<t xml:space="preserve">ANA X{76}<\/t>/.test(s1));
check('Folio landscape page setup (as PESO\'s file)', /paperSize="14" orientation="landscape"/.test(s1));
const s2 = parts['xl/worksheets/sheet2.xml'];
check('sheet 2: LAST REFERRED / PLACED / DATE and Maria\'s row', s2.includes('LAST REFERRED') && s2.includes('PLACED') && s2.includes('DATE') && s2.includes('03/20/2001') && /SANTOS, MARIA/.test(s2));
check('sheet 3: LMI sections + empty analysis boxes + activities table', parts['xl/worksheets/sheet3.xml'].includes('JOB VACANCIES SOLICITED')
  && parts['xl/worksheets/sheet3.xml'].includes('Analysis A.') && parts['xl/worksheets/sheet3.xml'].includes('ACTIVITIES/PROGRAMS IMPLEMENTED'));
const merges = [...s1.matchAll(/<mergeCell ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"\/>/g)].map((m) => [m[1], +m[2], m[3], +m[4]]);
const overlap = merges.some((a, i) => merges.some((b, j) => j > i && a[1] <= b[3] && b[1] <= a[3] && a[0] <= b[2] && b[0] <= a[2]));
check('no overlapping merged cells (Excel would refuse the file)', merges.length > 10 && !overlap);
const pdfLink = await pesoLink('pdf', adminT, signers);
const pdfFile = await fetch(`${ROOT}${pdfLink.data.url}`);
const pdfText = Buffer.from(await pdfFile.arrayBuffer()).toString('latin1');
check('PDF download: PESO layout, 3 pages, .pdf name', pdfFile.status === 200 && pdfText.startsWith('%PDF-1.4') && /\/Count 3 >>/.test(pdfText)
  && /filename="PESO-Reports-2001-03-01-to-2001-03-31\.pdf"/.test(pdfFile.headers.get('content-disposition') || ''));
check('PDF has the titles, the month, a name and the signer', pdfText.includes('(JOB APPLICANTS REGISTERED AND REFERRED)') && pdfText.includes('(JOB APPLICANTS PLACED)')
  && pdfText.includes('(LABOR MARKET INFORMATION UPDATES)') && pdfText.includes('(For the Month of March 2001)') && pdfText.includes('(TEST, REPORTA)') && pdfText.includes('(JUANA DELA CRUZ)'));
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
const sprsAgain = await fetch(`${ROOT}${(await call('POST', '/admin/reports/sprs/pdf-link?from=2001-03-01&to=2001-03-31', adminT)).data.url}`);
const sprsText = Buffer.from(await sprsAgain.arrayBuffer()).toString('latin1');
check('the SPRS PDF is unchanged (still its own one-page format)', sprsText.includes('(PESO STATISTICAL PERFORMANCE REPORTING SYSTEM)') && /\/Count 1 >>/.test(sprsText));
const forgedPeso = jwt.sign({ by: employerUser, from: '2001-03-01', to: '2001-03-31', kind: 'peso', fmt: 'xlsx' }, reportKey, { audience: 'report-pdf', expiresIn: 60, algorithm: 'HS256' });
check('a PESO report code naming a non-admin account -> 403', (await fetch(`${ROOT}/api/admin/reports/file/${forgedPeso}`)).status === 403);

await conn.end();
console.log(`\nReports: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
