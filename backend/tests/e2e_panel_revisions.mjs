// End-to-end checks: final-defense panel revisions (Dec 2026) that touch the backend.
//   - admin stats: count of scanned NSRP form pages (uploads, confirmed, job seekers)
//   - GET /api/nsrp/scan-history: the job seeker's earlier CONFIRMED scans (double-entry warning)
//   - employer applicant list: preferred work locations only (for sorting), never the whole NSRP form
// Run against a freshly reset demo/test database (npm run test:e2e does this).
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const { loadNsrpFull, saveNsrpFull } = require('../services/nsrpStore');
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
const login = async (email, password, role) => (await call('POST', '/auth/login', null, { email, password, role })).data.token;
const conn = await mysql.createConnection({
  host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', database: DB_NAME,
});
const seekerId = async (email) => (await conn.query(
  'SELECT js.id FROM job_seekers js JOIN users u ON u.id = js.user_id WHERE u.email = ?', [email]))[0][0].id;

const adminT = await login('admin@peso.gov.ph', 'Admin@123', 'admin');
const mariaT = await login('maria.santos@example.com', 'Test@123', 'job_seeker');
const anaT = await login('ana.bautista@example.com', 'Test@123', 'job_seeker');
const empT = await login('hr@techcorp.ph', 'Test@123', 'employer');
const maria = await seekerId('maria.santos@example.com');
// A tiny valid PNG (1x1) as the "scanned page"; only the upload record matters here.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

console.log('\n=== Admin stats: scanned NSRP forms ===');
const s0 = (await call('GET', '/admin/stats', adminT)).data;
check('stats has the three scan counts (numbers)', ['scanned_nsrp_uploads', 'scanned_nsrp_confirmed', 'scanned_nsrp_job_seekers'].every((k) => Number.isInteger(s0?.[k])), JSON.stringify(s0));
const [[db0]] = await conn.query('SELECT COUNT(*) n, COALESCE(SUM(ocr_confirmed),0) c, COUNT(DISTINCT job_seeker_id) j FROM uploaded_nsrp_forms');
check('counts match the database', s0.scanned_nsrp_uploads === Number(db0.n) && s0.scanned_nsrp_confirmed === Number(db0.c) && s0.scanned_nsrp_job_seekers === Number(db0.j));

console.log('\n=== Scan history (double-entry warning) ===');
const h0 = await call('GET', '/nsrp/scan-history', mariaT);
check('job seeker reads own scan history', h0.status === 200 && Number.isInteger(h0.data?.confirmed_uploads), JSON.stringify(h0));
const before = h0.data.confirmed_uploads;
const up = await call('POST', '/nsrp/upload', mariaT, { image_base64: PNG });
check('Maria uploads a page', up.status === 201 && up.data?.upload_id);
const s1 = (await call('GET', '/admin/stats', adminT)).data;
check('admin count: +1 scanned page', s1.scanned_nsrp_uploads === s0.scanned_nsrp_uploads + 1);
check('admin count: confirmed unchanged by an unconfirmed upload', s1.scanned_nsrp_confirmed === s0.scanned_nsrp_confirmed);
check('scan history: an unconfirmed upload does not count', (await call('GET', '/nsrp/scan-history', mariaT)).data.confirmed_uploads === before);
await conn.query('UPDATE uploaded_nsrp_forms SET ocr_confirmed = TRUE WHERE id = ?', [up.data.upload_id]);
const h1 = (await call('GET', '/nsrp/scan-history', mariaT)).data;
check('scan history: a confirmed scan counts', h1.confirmed_uploads === before + 1 && !!h1.last_confirmed_at, JSON.stringify(h1));
check('admin count: +1 confirmed', (await call('GET', '/admin/stats', adminT)).data.scanned_nsrp_confirmed === s0.scanned_nsrp_confirmed + 1);
// Job seeker list: form photo counts per job seeker (no need to open each one)
const listPhotos = async () => (await call('GET', '/admin/job-seekers', adminT)).data.job_seekers;
const seekersNow = await listPhotos();
const mariaRow = seekersNow.find((s) => s.id === maria);
const anaRow = seekersNow.find((s) => /ana\.bautista/.test(s.email));
const [[mariaDb]] = await conn.query('SELECT COUNT(*) n, COALESCE(SUM(ocr_confirmed),0) c FROM uploaded_nsrp_forms WHERE job_seeker_id = ?', [maria]);
check('list: Maria form photos = uploads and confirmed in the database', mariaRow?.nsrp_photo_count === Number(mariaDb.n) && mariaRow?.nsrp_photo_confirmed === Number(mariaDb.c) && mariaRow.nsrp_photo_count >= 1, JSON.stringify({ c: mariaRow?.nsrp_photo_count, k: mariaRow?.nsrp_photo_confirmed }));
check('list: a job seeker with no uploads shows 0 / 0', anaRow?.nsrp_photo_count === 0 && anaRow?.nsrp_photo_confirmed === 0);
check('list: no images in the list answer', !JSON.stringify(seekersNow).includes('data:image'));
const up2 = await call('POST', '/nsrp/upload', mariaT, { image_base64: PNG });
const mariaAfter = (await listPhotos()).find((s) => s.id === maria);
check('list: a new unconfirmed upload adds 1 uploaded, confirmed unchanged', up2.status === 201 && mariaAfter.nsrp_photo_count === mariaRow.nsrp_photo_count + 1 && mariaAfter.nsrp_photo_confirmed === mariaRow.nsrp_photo_confirmed);
check("another job seeker's history is separate", (await call('GET', '/nsrp/scan-history', anaT)).data.confirmed_uploads === 0);
check('employer cannot read scan history -> 403', (await call('GET', '/nsrp/scan-history', empT)).status === 403);
check('no login -> 401', (await call('GET', '/nsrp/scan-history')).status === 401);
check('employer cannot read admin stats -> 403', (await call('GET', '/admin/stats', empT)).status === 403);

console.log('\n=== Employer applicant list: preferred locations only ===');
const jobs = (await call('GET', '/employer/jobs', empT)).data.jobs || [];
const job = jobs.find((j) => Number(j.applicant_count) > 0);
check('employer has a job with an applicant', !!job);
const list = await call('GET', `/employer/jobs/${job.id}/applicants`, empT);
const a = (list.data?.applicants || []).find((x) => x.job_seeker_id === maria);
check('applicant list loads with Maria', list.status === 200 && !!a);
check('preferred local locations are a list', Array.isArray(a?.preferred_local_locations) && a.preferred_local_locations.length > 0, JSON.stringify(a?.preferred_local_locations));
check('preferred overseas locations are a list', Array.isArray(a?.preferred_overseas_locations));
check('preferred work location answer is included', typeof a?.preferred_work_location === 'string');
check('the whole NSRP form is NOT sent to the employer', !('nsrp_full_data' in (a || {})));
const full = await loadNsrpFull(conn, maria);
check('locations match the saved NSRP Section II', JSON.stringify(a.preferred_local_locations) === JSON.stringify((full.local_location_list || []).map((v) => String(v).trim()).filter(Boolean)));

console.log('\n=== Job list: matched skill counts (for "Most matched skills first") ===');
for (const [who, token] of [['Maria', mariaT], ['Ana', anaT]]) {
  const list = (await call('GET', '/jobs', token)).data.jobs || [];
  check(`${who}: every job has matched_count and total_required_skills`, list.length > 0 && list.every((j) => Number.isInteger(j.matched_count) && Number.isInteger(j.total_required_skills)));
  let same = true;
  for (const j of list) {
    const m = (await call('GET', `/jobs/${j.id}/match`, token)).data;
    if (m?.matched_count !== j.matched_count || m?.total_required !== j.total_required_skills) same = false;
  }
  check(`${who}: counts equal the job details screen (same matching rule)`, same);
  const dates = list.map((j) => new Date(j.posted_at).getTime());
  check(`${who}: server order is still newest first`, dates.every((d, i) => !i || dates[i - 1] >= d));
}
const empList = (await call('GET', '/jobs', empT)).data.jobs || [];
check('employer job list has no job seeker match counts', empList.every((j) => !('matched_count' in j)));
const anaJobs = (await call('GET', '/jobs', anaT)).data.jobs || [];
check('Ana matches at least one job (demo data)', anaJobs.some((j) => j.matched_count > 0));

console.log('\n=== One sign-in for all roles (role read from the account) ===');
{
  const signIn = (body) => call('POST', '/auth/login', null, body);
  for (const [email, password, role] of [
    ['maria.santos@example.com', 'Test@123', 'job_seeker'],
    ['hr@techcorp.ph', 'Test@123', 'employer'],
    ['admin@peso.gov.ph', 'Admin@123', 'admin'],
  ]) {
    const r = await signIn({ email, password });
    check(`${role}: signs in without choosing a role and gets the ${role} role`, r.status === 200 && r.data?.user?.role === role && !!r.data?.token, JSON.stringify(r.data));
  }
  check('older app sending the matching role still works', (await signIn({ email: 'maria.santos@example.com', password: 'Test@123', role: 'job_seeker' })).status === 200);
  const wrong = await signIn({ email: 'maria.santos@example.com', password: 'Test@123', role: 'admin' });
  check('older app sending a different role is still refused (403)', wrong.status === 403);
  check('an invalid role value is refused (400)', (await signIn({ email: 'maria.santos@example.com', password: 'Test@123', role: 'superadmin' })).status === 400);
  check('missing password -> 400', (await signIn({ email: 'maria.santos@example.com' })).status === 400);
  const bad = await signIn({ email: 'maria.santos@example.com', password: 'wrong-pass' });
  const unknown = await signIn({ email: 'nobody.here@example.com', password: 'wrong-pass' });
  check('wrong password and unknown email give the same 401 message', bad.status === 401 && unknown.status === 401 && bad.data?.error === unknown.data?.error);
  const job = await signIn({ email: 'maria.santos@example.com', password: 'Test@123' });
  check("a job seeker's token cannot open admin pages (403)", (await call('GET', '/admin/stats', job.data.token)).status === 403);
  check("a job seeker's token cannot open employer pages (403)", (await call('GET', '/employer/jobs', job.data.token)).status === 403);
}

console.log('\n=== NSRP Section VIII ticks count for skill matching ===');
{
  const { SECTION8_TO_SKILL } = require('../services/section8Skills');
  const fs = require('fs');
  const appFile = fs.readFileSync(path.join(backendDir, '..', 'frontend', 'src', 'utils', 'skills.ts'), 'utf8');
  const start = appFile.indexOf('export const SECTION8_TO_SKILL');
  const block = appFile.slice(start, appFile.indexOf('};', start));
  const appMap = Object.fromEntries([...block.matchAll(/^\s*'?([^':\n]+?)'?:\s*'([^']+)',/gm)].map((m) => [m[1], m[2]]));
  check('the app and the server use the same Section VIII table (all 17 boxes)', JSON.stringify(appMap) === JSON.stringify(SECTION8_TO_SKILL) && Object.keys(SECTION8_TO_SKILL).length === 17, JSON.stringify(appMap));
  const catalog = (await call('GET', '/skills', mariaT)).data.skills || [];
  const skillId = (name) => catalog.find((k) => k.skill_name === name)?.id;
  check('all 17 linked skills exist in the skills list (68 skills with Painter/Artist)', Object.values(SECTION8_TO_SKILL).every((n) => skillId(n)) && catalog.length === 68, `${catalog.length}`);

  const job = await call('POST', '/employer/jobs', empT, {
    job_title: 'Delivery Driver (test)', job_description: 'Test job for Section VIII matching.', job_type: 'full-time',
    location: 'Opol', vacancies: 1, required_skills: [{ skill_id: skillId('Driving') }, { skill_id: skillId('Tailoring') }, { skill_id: skillId('Painter/Artist') }],
  });
  const jobId = job.data?.job?.id || job.data?.job_id || job.data?.id;
  check('employer can require Painter/Artist (job needs Driving, Tailoring, Painter/Artist)', job.status === 201 && !!jobId, JSON.stringify(job.data));

  const email = `section8.${Date.now()}@example.com`;
  const reg = await call('POST', '/auth/register', null, { email, password: 'Test@123', role: 'job_seeker', profile: { first_name: 'Rico', last_name: 'Testcase' } });
  const t = reg.data?.token;
  const saveFull = (full) => call('POST', '/job-seeker/profile', t, { first_name: 'Rico', last_name: 'Testcase', nsrp_full_data: full });
  const match = async () => (await call('GET', `/jobs/${jobId}/match`, t)).data;

  const m0 = await match();
  check('no skills and no Section VIII ticks: 0 matched, skills_confirmed false', m0.matched_count === 0 && m0.skills_confirmed === false, JSON.stringify(m0));
  await saveFull({ other_skills_checked: ['Driver'], other_skills_acquired: 'Driver' });
  const m1 = await match();
  check('ticking DRIVER in Section VIII matches Driving', m1.matched_count === 1 && m1.matched_skills.some((k) => k.skill_name === 'Driving'), JSON.stringify(m1));
  check('Tailoring is still missing', m1.unmatched_required_skills.some((k) => k.skill_name === 'Tailoring'));
  check('the comparison counts the Section VIII skill as a profile skill', m1.skills_confirmed === true);
  const listed = ((await call('GET', '/jobs', t)).data.jobs || []).find((j) => j.id === jobId);
  check('job list count uses the same skills (1 of 3)', listed?.matched_count === 1 && listed?.total_required_skills === 3);
  await call('POST', '/job-seeker/skills', t, { skills: [{ skill_id: skillId('Driving') }] });
  check('Driving picked in the list too: still counted once', (await match()).matched_count === 1);
  await call('POST', '/job-seeker/skills', t, { skills: [] });
  await saveFull({ other_skills_checked: ['Painter/Artist'], other_skills_acquired: 'Painter/Artist', other_skills_other: 'BAKING' });
  const mp = await match();
  check('ticking PAINTER/ARTIST matches Painter/Artist; the Others text (BAKING) does not count', mp.matched_count === 1 && mp.matched_skills.some((k) => k.skill_name === 'Painter/Artist'), JSON.stringify(mp.matched_skills));
  await saveFull({ other_skills_checked: [], other_skills_acquired: '' });
  check('unticking removes it: 0 matched', (await match()).matched_count === 0);
  const rico = await seekerId(email);
  await saveNsrpFull(conn, rico, { other_skills_acquired: 'Driver\nTailoring' });
  check('older profiles (summary text only) count the same way: 2 matched', (await match()).matched_count === 2);
  await saveNsrpFull(conn, rico, { other_skills_acquired: 'Computer Literate\nOthers: screwdriver repair and tailoring of bags' });
  check('free text in an older summary never counts (screwdriver / tailoring inside Others): 0 matched', (await match()).matched_count === 0);
  const adminView = (await call('GET', `/admin/job-seekers/${rico}/profile`, adminT)).data;
  const adminSkills = adminView?.skills || adminView?.profile?.skills || [];
  // Rico's summary is now "Computer Literate" + an Others line: the admin sees Computer Literacy, marked, and nothing from the free text.
  check('admin profile view lists the Section VIII skills, marked (no free-text skills)', adminSkills.length === 1 && adminSkills[0].skill_name === 'Computer Literacy' && adminSkills[0].from_section8 === true, JSON.stringify(adminSkills).slice(0, 200));
  const tJose = (await call('POST', '/auth/register', null, { email: `jose.${Date.now()}@example.com`, password: 'Test@123', role: 'job_seeker', profile: { first_name: 'José', last_name: 'Peña' } })).data.token;
  const link = (await call('POST', '/nsrp-pdf/link', tJose)).data.url;
  const pdfRes = await fetch(BASE.replace(/\/api$/, '') + link);
  check('PDF file name keeps Ñ and accents as plain letters (NSRP-Form-1-PENA-JOSE.pdf)', /filename="NSRP-Form-1-PENA-JOSE\.pdf"/.test(pdfRes.headers.get('content-disposition') || ''), pdfRes.headers.get('content-disposition'));
  const [[saved]] = await conn.query('SELECT COUNT(*) n FROM job_seeker_skills WHERE job_seeker_id = ?', [rico]);
  check('nothing new is saved in job_seeker_skills', Number(saved.n) === 0);
}

await conn.end();
console.log(`\nPanel revisions: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
