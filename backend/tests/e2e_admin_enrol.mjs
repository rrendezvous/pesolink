// End-to-end checks: PESO Admin enrols a walk-in job seeker and encodes their NSRP form (panel revision, Dec 2026).
// Rules: the job seeker types their own password; duplicate check on name + date of birth; PESO may encode only a
// Not Submitted / Needs Revision profile of an active account; the job seeker's in-app certification time is NOT set
// (the signed paper NSRP Form 1 kept at PESO stands in for it); verification stays in the normal NSRP queue.
// Run on a freshly reset test database.
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const { attachNsrp } = require('../services/nsrpStore');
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
const login = async (email, password) => (await call('POST', '/auth/login', null, { email, password }));
const conn = await mysql.createConnection({
  host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', database: DB_NAME,
  dateStrings: ['DATE'], // same as the app (db.js): DATE columns as 'YYYY-MM-DD'
});
const asObj = (v) => (typeof v === 'string' ? JSON.parse(v || '{}') : (v || {}));
const row = async (id) => {
  const r = (await conn.query('SELECT js.*, u.email, u.account_status FROM job_seekers js JOIN users u ON u.id = js.user_id WHERE js.id = ?', [id]))[0][0];
  return r ? attachNsrp(conn, r) : r;
};

const adminT = (await login('admin@peso.gov.ph', 'Admin@123')).data.token;
const empT = (await login('hr@techcorp.ph', 'Test@123')).data.token;
const anaT = (await login('ana.bautista@example.com', 'Test@123')).data.token;
const mariaT = (await login('maria.santos@example.com', 'Test@123')).data.token;
const stamp = Date.now();
const walkIn = {
  first_name: 'Rosa', middle_name: 'Lim', last_name: 'Dagohoy', suffix: '', date_of_birth: '1998-04-12',
  email: `rosa.walkin.${stamp}@example.com`, password: 'Walkin@1',
};

console.log('\n=== Access ===');
check('employer cannot enrol -> 403', (await call('POST', '/admin/encode/enrol', empT, walkIn)).status === 403);
check('job seeker cannot enrol -> 403', (await call('POST', '/admin/encode/enrol', anaT, walkIn)).status === 403);
check('no login -> 401', (await call('POST', '/admin/encode/enrol', null, walkIn)).status === 401);
check('employer cannot read a profile for encoding -> 403', (await call('GET', '/admin/encode/1', empT)).status === 403);

console.log('\n=== Enrol: checks ===');
check('names required -> 400', (await call('POST', '/admin/encode/enrol', adminT, { ...walkIn, first_name: ' ' })).status === 400);
check('date of birth required -> 400', (await call('POST', '/admin/encode/enrol', adminT, { ...walkIn, date_of_birth: '' })).status === 400);
check('not a real date -> 400', (await call('POST', '/admin/encode/enrol', adminT, { ...walkIn, date_of_birth: '1998-02-30' })).status === 400);
check('date of birth in the future -> 400', (await call('POST', '/admin/encode/enrol', adminT, { ...walkIn, date_of_birth: '2999-01-01' })).status === 400);
check('bad email -> 400', (await call('POST', '/admin/encode/enrol', adminT, { ...walkIn, email: 'rosa@' })).status === 400);
check('password under 6 characters -> 400', (await call('POST', '/admin/encode/enrol', adminT, { ...walkIn, password: '12345' })).status === 400);
const taken = await call('POST', '/admin/encode/enrol', adminT, { ...walkIn, email: 'maria.santos@example.com' });
check('email already used -> 409 EMAIL_TAKEN', taken.status === 409 && taken.data?.code === 'EMAIL_TAKEN', JSON.stringify(taken.data));

console.log('\n=== Enrol: new walk-in ===');
const [[{ n: usersBefore }]] = await conn.query('SELECT COUNT(*) n FROM users');
const made = await call('POST', '/admin/encode/enrol', adminT, { ...walkIn, first_name: '  rosa ', suffix: 'jr.' });
check('account created (201)', made.status === 201 && Number.isInteger(made.data?.job_seeker_id), JSON.stringify(made.data));
const rosaId = made.data.job_seeker_id;
let rosa = await row(rosaId);
check('names saved in capitals', rosa.first_name === 'ROSA' && rosa.middle_name === 'LIM' && rosa.last_name === 'DAGOHOY');
check('date of birth saved', rosa.date_of_birth === '1998-04-12', String(rosa.date_of_birth));
check('suffix kept on the NSRP form (capitals)', asObj(rosa.nsrp_full_data).suffix === 'JR.', JSON.stringify(rosa.nsrp_full_data));
check('account active, profile Not Submitted', rosa.account_status === 'active' && rosa.nsrp_status === 'not_submitted');
check('no in-app certification time', rosa.nsrp_certified_at === null);
const rosaLogin = await login(walkIn.email, walkIn.password);
check('the job seeker signs in with the password they typed', rosaLogin.status === 200 && rosaLogin.data?.user?.role === 'job_seeker', JSON.stringify(rosaLogin.data));
const rosaT = rosaLogin.data.token;
const rosaAlerts = (await call('GET', '/notifications', rosaT)).data?.notifications || [];
check('the job seeker gets "Account Created by PESO"', rosaAlerts.some((a) => a.title === 'Account Created by PESO'));

console.log('\n=== Possible duplicate (same name + date of birth) ===');
const dupBody = { ...walkIn, first_name: 'ROSA', last_name: 'dagohoy', email: `rosa.second.${stamp}@example.com` };
const dup = await call('POST', '/admin/encode/enrol', adminT, dupBody);
check('same name + date of birth -> 409 POSSIBLE_DUPLICATE with the match', dup.status === 409 && dup.data?.code === 'POSSIBLE_DUPLICATE'
  && dup.data.matches?.some((m) => m.id === rosaId && m.email === walkIn.email), JSON.stringify(dup.data));
const [[{ n: usersMid }]] = await conn.query('SELECT COUNT(*) n FROM users');
check('nothing is created when the duplicate is flagged', Number(usersMid) === Number(usersBefore) + 1);
const other = await call('POST', '/admin/encode/enrol', adminT, { ...dupBody, confirm_new_person: true });
check('PESO confirms a different person -> 201', other.status === 201, JSON.stringify(other.data));
const padded = await call('POST', '/admin/encode/enrol', adminT, { ...walkIn, first_name: 'Padded', email: `padded.${stamp}@example.com`, date_of_birth: ' 1995-06-20 ' });
check('a date of birth with spaces is trimmed and saved', padded.status === 201 && (await row(padded.data.job_seeker_id)).date_of_birth === '1995-06-20', JSON.stringify(padded.data));
const otherDob = await call('POST', '/admin/encode/enrol', adminT, { ...walkIn, email: `rosa.third.${stamp}@example.com`, date_of_birth: '1998-04-13' });
check('same name, different date of birth -> no duplicate warning', otherDob.status === 201, JSON.stringify(otherDob.data));

console.log('\n=== Encode the NSRP form ===');
const g = await call('GET', `/admin/encode/${rosaId}`, adminT);
check('PESO opens the profile for encoding (can_encode)', g.status === 200 && g.data?.can_encode === true && g.data?.profile?.email === walkIn.email, JSON.stringify(g.data?.can_encode));
// A complete NSRP profile: Ana's (seeded and verified), with Rosa's own name and date of birth.
const ana = (await call('GET', '/job-seeker/profile', anaT)).data;
const full = typeof ana.profile.nsrp_full_data === 'string' ? JSON.parse(ana.profile.nsrp_full_data) : ana.profile.nsrp_full_data;
const body = {
  ...ana.profile, first_name: 'Rosa', middle_name: 'Lim', last_name: 'Dagohoy', date_of_birth: '1998-04-12',
  nsrp_full_data: { ...full, suffix: 'JR.' },
};
for (const k of ['id', 'user_id', 'nsrp_status', 'nsrp_certified_at', 'nsrp_submitted_at', 'nsrp_reviewed_at', 'nsrp_reviewed_by', 'created_at', 'updated_at']) delete body[k];
check('the job seeker has no submit yet before encoding: incomplete submit -> 400 with the missing items',
  await (async () => { const r = await call('POST', `/admin/encode/${rosaId}/submit`, adminT, { paper_form_signed: true }); return r.status === 400 && Array.isArray(r.data?.missing_fields) && r.data.missing_fields.length > 0; })());
const saved = await call('POST', `/admin/encode/${rosaId}/profile`, adminT, body);
check('PESO saves the NSRP form (same save as the job seeker)', saved.status === 200 && saved.data?.profile?.first_name === 'ROSA', JSON.stringify(saved.data?.error));
const skills = await call('POST', `/admin/encode/${rosaId}/skills`, adminT, { skills: ana.skills.map((s) => ({ skill_id: s.id, proficiency_level: 'intermediate' })) });
check('PESO saves the skills', skills.status === 200 && skills.data?.skills?.length === ana.skills.length);
check('skills must be a list -> 400', (await call('POST', `/admin/encode/${rosaId}/skills`, adminT, { skills: 'x' })).status === 400);
check('a bad date of birth is refused like the job seeker\'s save -> 400', (await call('POST', `/admin/encode/${rosaId}/profile`, adminT, { ...body, date_of_birth: '2999-01-01' })).status === 400);
rosa = await row(rosaId);
check('saved values follow the job seeker\'s rules (block letters, profile complete)', rosa.city === String(ana.profile.city || '').toUpperCase() && rosa.profile_completed === 1, `${rosa.city} ${rosa.profile_completed}`);
check('the job seeker sees PESO\'s saved form', (await call('GET', '/job-seeker/profile', rosaT)).data?.profile?.last_name === 'DAGOHOY');

console.log('\n=== Submit for verification ===');
const noPaper = await call('POST', `/admin/encode/${rosaId}/submit`, adminT, {});
check('without "paper form signed" -> 400 PAPER_FORM_REQUIRED', noPaper.status === 400 && noPaper.data?.code === 'PAPER_FORM_REQUIRED');
const sub = await call('POST', `/admin/encode/${rosaId}/submit`, adminT, { paper_form_signed: true });
check('PESO submits -> Submitted', sub.status === 200 && sub.data?.nsrp_status === 'submitted', JSON.stringify(sub.data));
rosa = await row(rosaId);
check('status Submitted with a submitted time', rosa.nsrp_status === 'submitted' && !!rosa.nsrp_submitted_at);
check('in-app certification time still empty (paper form instead)', rosa.nsrp_certified_at === null);
const adminAlerts = (await call('GET', '/notifications', adminT)).data?.notifications || [];
check('PESO Admin gets "NSRP Profile Encoded by PESO" (paper form on file)', adminAlerts.some((a) => a.title === 'NSRP Profile Encoded by PESO' && /paper NSRP Form 1 on file/.test(a.message) && /ROSA DAGOHOY/.test(a.message)));
check('the alert names the PESO Admin who encoded it', adminAlerts.some((a) => a.title === 'NSRP Profile Encoded by PESO' && /by admin@peso\.gov\.ph/.test(a.message)), JSON.stringify(adminAlerts[0]));
const rosaAlerts2 = (await call('GET', '/notifications', rosaT)).data?.notifications || [];
check('the job seeker is told PESO sent it for verification', rosaAlerts2.some((a) => a.title === 'NSRP Profile Sent to PESO'));
const queue = (await call('GET', '/admin/job-seekers', adminT)).data;
const listed = (queue?.job_seekers || queue || []).find?.((s) => s.id === rosaId);
check('it is in the normal NSRP list as Submitted', !!listed && listed.nsrp_status === 'submitted', JSON.stringify(listed || queue).slice(0, 200));

console.log('\n=== What PESO may not encode ===');
const locked = await call('POST', `/admin/encode/${rosaId}/profile`, adminT, body);
check('a Submitted profile cannot be encoded -> 409 NOT_ENCODABLE', locked.status === 409 && locked.data?.code === 'NOT_ENCODABLE', JSON.stringify(locked.data));
check('nor its skills -> 409', (await call('POST', `/admin/encode/${rosaId}/skills`, adminT, { skills: [] })).status === 409);
check('nor submitted again -> 409', (await call('POST', `/admin/encode/${rosaId}/submit`, adminT, { paper_form_signed: true })).status === 409);
check('GET says it cannot be encoded now', (await call('GET', `/admin/encode/${rosaId}`, adminT)).data?.can_encode === false);
const maria = (await conn.query("SELECT js.id FROM job_seekers js JOIN users u ON u.id = js.user_id WHERE u.email = 'maria.santos@example.com'"))[0][0].id;
const mariaBefore = await row(maria);
const mv = await call('POST', `/admin/encode/${maria}/profile`, adminT, body);
check('a PESO-Verified profile cannot be encoded -> 409', mv.status === 409 && mv.data?.nsrp_status === 'verified');
const mariaAfter = await row(maria);
check('the verified profile is unchanged', mariaAfter.first_name === mariaBefore.first_name && JSON.stringify(mariaAfter.nsrp_full_data) === JSON.stringify(mariaBefore.nsrp_full_data) && mariaAfter.nsrp_status === 'verified');
check('an unknown job seeker -> 404', (await call('POST', '/admin/encode/999999/profile', adminT, body)).status === 404);
check('a bad id -> 400', (await call('GET', '/admin/encode/abc', adminT)).status === 400);

console.log('\n=== Needs Revision: PESO fixes and resubmits ===');
// As if the job seeker had certified in the app before the profile was returned: PESO's resubmission must clear it.
await conn.query("UPDATE job_seekers SET nsrp_status = 'needs_revision', nsrp_review_notes = 'Check the address', nsrp_certified_at = '2026-11-01 09:00:00' WHERE id = ?", [rosaId]);
check('Needs Revision can be encoded again', (await call('POST', `/admin/encode/${rosaId}/profile`, adminT, body)).status === 200);
const re = await call('POST', `/admin/encode/${rosaId}/submit`, adminT, { paper_form_signed: true });
rosa = await row(rosaId);
check('resubmitted: Submitted, PESO note cleared', re.status === 200 && rosa.nsrp_status === 'submitted' && rosa.nsrp_review_notes === null);
check('an earlier in-app certification time is cleared (PESO encoded these answers)', rosa.nsrp_certified_at === null, String(rosa.nsrp_certified_at));
check('PESO Admin gets "NSRP Profile Resubmitted by PESO"', ((await call('GET', '/notifications', adminT)).data?.notifications || []).some((a) => a.title === 'NSRP Profile Resubmitted by PESO'));

console.log('\n=== Deactivated account ===');
const second = other.data.job_seeker_id;
await call('PUT', `/admin/job-seekers/${second}/deactivate`, adminT, { reason: 'test' });
const dz = await call('POST', `/admin/encode/${second}/profile`, adminT, body);
check('a deactivated account cannot be encoded -> 400 ACCOUNT_DEACTIVATED', dz.status === 400 && dz.data?.code === 'ACCOUNT_DEACTIVATED', JSON.stringify(dz.data));

console.log('\n=== A self-registered job seeker who comes to the office ===');
const self = await call('POST', '/auth/register', null, { email: `self.office.${stamp}@example.com`, password: 'Test@123', role: 'job_seeker', profile: { first_name: 'Nilo', last_name: 'Paras' } });
const selfId = (await conn.query('SELECT js.id FROM job_seekers js JOIN users u ON u.id = js.user_id WHERE u.email = ?', [`self.office.${stamp}@example.com`]))[0][0].id;
const selfSave = await call('POST', `/admin/encode/${selfId}/profile`, adminT, { ...body, first_name: 'Nilo', last_name: 'Paras', date_of_birth: '1990-01-01' });
check('PESO can encode a Not Submitted self-registered profile', self.status === 201 && selfSave.status === 200);
const selfOwn = await call('POST', '/job-seeker/profile', self.data.token, { ...body, first_name: 'Nilo', last_name: 'Paras', date_of_birth: '1990-01-01', city: 'Tagoloan' });
check('the job seeker can still save their own profile afterwards (shared save code)', selfOwn.status === 200 && selfOwn.data?.profile?.city === 'TAGOLOAN', JSON.stringify(selfOwn.data?.error));

await conn.end();
console.log(`\nAdmin enrol: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
