// End-to-end checks: database normalization, Phase 1 (migrate-normalize.js).
// 1. The normalized tables and rules are in place (skill_categories, unique logins, reviewer links, indexes).
// 2. The API answers keep the same shape (skills still come with their category name).
// 3. The migration itself: the test database is put back into the OLD shape, then migrated again; every skill
//    must keep its category and every row count must stay the same. Running it a second time changes nothing.
// 4. Phase 2 (NSRP answers in their own tables): the same round trip for the NSRP answers and PESO's assessment,
//    the safety stops, and the rules of the new tables.
// Run on a freshly reset test database.
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const backendDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
require('dotenv').config({ path: path.join(backendDir, '.env') });
const mysql = require('mysql2/promise');
const { phase1, phase2 } = require(path.join(backendDir, 'migrate-normalize.js'));
const store = require(path.join(backendDir, 'services', 'nsrpStore.js'));
const { nsrpFingerprint } = require(path.join(backendDir, 'services', 'nsrpReview.js'));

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
const one = async (sql, params) => (await conn.query(sql, params))[0];
const has = async (sql, params) => (await one(sql, params)).length > 0;
const hasColumn = (t, c) => has('SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [DB_NAME, t, c]);
const hasIndex = (t, n) => has('SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ?', [DB_NAME, t, n]);
const hasFk = (t, n) => has("SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND CONSTRAINT_NAME = ? AND CONSTRAINT_TYPE = 'FOREIGN KEY'", [DB_NAME, t, n]);
const skillsWithCategory = () => one(`SELECT s.id, s.skill_name, c.name AS category FROM skills s
  LEFT JOIN skill_categories c ON c.id = s.category_id ORDER BY s.id`);
async function counts() {
  const out = {};
  for (const t of ['users', 'job_seekers', 'employers', 'peso_admins', 'skills', 'job_seeker_skills', 'job_posts',
    'job_required_skills', 'job_applications', 'application_status_history', 'notifications', 'uploaded_nsrp_forms']) {
    out[t] = (await one(`SELECT COUNT(*) AS n FROM \`${t}\``))[0].n;
  }
  return out;
}
// Runs fn inside a transaction that is always undone, and returns the MySQL error code (or 'OK').
async function tryAndUndo(fn) {
  await conn.beginTransaction();
  try { await fn(); return 'OK'; } catch (e) { return e.code; } finally { await conn.rollback(); }
}

console.log('1. Normalized tables and rules');
check('skill_categories table exists', await has('SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [DB_NAME, 'skill_categories']));
check('skills has category_id and no old category text column', (await hasColumn('skills', 'category_id')) && !(await hasColumn('skills', 'category')));
const noCategory = (await one('SELECT COUNT(*) AS n FROM skills WHERE category_id IS NULL'))[0].n;
check('every skill has a category', noCategory === 0, `(${noCategory} without)`);
const catNames = (await one('SELECT name FROM skill_categories ORDER BY sort_order, id')).map((r) => r.name);
check('each category name is stored once', new Set(catNames).size === catNames.length);
check('the NSRP Section VIII-related group is first in the list', catNames[0] === 'NSRP Section VIII-related skills', catNames[0]);
check('skills.category_id is linked to skill_categories', await hasFk('skills', 'fk_skills_category'));
for (const t of ['job_seekers', 'employers', 'peso_admins']) check(`${t}: one profile per login (unique user_id)`, await hasIndex(t, `uq_${t}_user`));
check('job_seekers.nsrp_reviewed_by is linked to users', await hasFk('job_seekers', 'fk_job_seekers_reviewed_by'));
check('job_applications.referral_reviewed_by is linked to users', await hasFk('job_applications', 'fk_applications_reviewed_by'));
for (const [t, n] of [['job_seekers', 'idx_job_seekers_nsrp_status'], ['job_seekers', 'idx_job_seekers_city'],
  ['job_posts', 'idx_job_posts_location'], ['job_posts', 'idx_job_posts_posted_at'], ['users', 'idx_users_created_at'],
  ['application_status_history', 'idx_history_changed_at'], ['uploaded_nsrp_forms', 'idx_uploads_uploaded_at']]) {
  check(`index ${n}`, await hasIndex(t, n));
}

console.log('2. The database refuses bad records');
const seeker = (await one('SELECT user_id, first_name, last_name FROM job_seekers LIMIT 1'))[0];
check('a second job seeker profile for the same login is refused',
  (await tryAndUndo(() => conn.query('INSERT INTO job_seekers (user_id, first_name, last_name) VALUES (?, ?, ?)',
    [seeker.user_id, seeker.first_name, seeker.last_name]))) === 'ER_DUP_ENTRY');
const missingUser = (await one('SELECT COALESCE(MAX(id), 0) + 1000 AS id FROM users'))[0].id;
check('a reviewer that is not a user is refused (profiles)',
  (await tryAndUndo(() => conn.query('UPDATE job_seekers SET nsrp_reviewed_by = ? LIMIT 1', [missingUser]))) === 'ER_NO_REFERENCED_ROW_2');
check('a skill in a category that does not exist is refused',
  (await tryAndUndo(() => conn.query('UPDATE skills SET category_id = 999999 LIMIT 1'))) === 'ER_NO_REFERENCED_ROW_2');

console.log('3. API answers keep the same shape');
const adminT = await login('admin@peso.gov.ph', 'Admin@123');
const seekerT = await login('ana.bautista@example.com', 'Test@123');
const list = await call('GET', '/skills', seekerT);
const skills = list.data?.skills || [];
check('GET /skills works for a job seeker', list.status === 200 && skills.length > 0, String(list.status));
check('each skill has id, skill_name, category, created_at (same keys as before)',
  skills.every((s) => Object.keys(s).sort().join(',') === 'category,created_at,id,skill_name'));
const dbSkills = await skillsWithCategory();
check('each skill shows the category stored for it',
  skills.length === dbSkills.length && skills.every((s) => dbSkills.find((d) => d.id === s.id)?.category === s.category));
const added = await call('POST', '/skills', adminT, { skill_name: 'Normalize Check Skill', category: 'Normalize Check Group' });
check('admin adds a skill with a new category -> 201', added.status === 201, JSON.stringify(added.data));
const addedRow = (await one(`SELECT c.name, c.sort_order FROM skills s JOIN skill_categories c ON c.id = s.category_id WHERE s.id = ?`, [added.data?.id]))[0];
check('the new category is stored once and placed last',
  addedRow?.name === 'Normalize Check Group' && addedRow.sort_order === Math.max(...(await one('SELECT sort_order FROM skill_categories')).map((r) => r.sort_order)));
const again = await call('POST', '/skills', adminT, { skill_name: 'Normalize Check Skill 2', category: 'Normalize Check Group' });
const groupRows = (await one("SELECT COUNT(*) AS n FROM skill_categories WHERE name = 'Normalize Check Group'"))[0].n;
check('a second skill in the same category reuses it (no copy)', again.status === 201 && groupRows === 1, String(groupRows));
await conn.query("DELETE FROM skills WHERE skill_name IN ('Normalize Check Skill', 'Normalize Check Skill 2')");
await conn.query("DELETE FROM skill_categories WHERE name = 'Normalize Check Group'");

console.log('4. Migration from the old shape keeps every value');
const beforeSkills = await skillsWithCategory();
const beforeCounts = await counts();
// Back to the old shape: category text inside skills, no categories table, no reviewer links, no new indexes.
await conn.query('ALTER TABLE skills ADD COLUMN category VARCHAR(50) NULL AFTER skill_name');
await conn.query('UPDATE skills s JOIN skill_categories c ON c.id = s.category_id SET s.category = c.name');
await conn.query('ALTER TABLE skills DROP FOREIGN KEY fk_skills_category');
await conn.query('ALTER TABLE skills DROP COLUMN category_id');
await conn.query('DROP TABLE skill_categories');
await conn.query('ALTER TABLE job_seekers DROP FOREIGN KEY fk_job_seekers_reviewed_by');
await conn.query('ALTER TABLE job_applications DROP FOREIGN KEY fk_applications_reviewed_by');
await conn.query('DROP INDEX idx_job_seekers_city ON job_seekers');
await conn.query('DROP INDEX idx_users_created_at ON users');
const oldShape = await one('SELECT id, skill_name, category FROM skills ORDER BY id');
check('old shape prepared (categories back inside skills)', oldShape.length === beforeSkills.length
  && oldShape.every((s, i) => s.category === beforeSkills[i].category));

const log1 = [];
let err1 = null;
try { await phase1(conn, DB_NAME, (m) => log1.push(m)); } catch (e) { err1 = e.message; }
check('migration finished without stopping', err1 === null, err1 || '');
const afterSkills = await skillsWithCategory();
check('every skill kept its id, name and category',
  afterSkills.length === beforeSkills.length && afterSkills.every((s, i) => s.id === beforeSkills[i].id
    && s.skill_name === beforeSkills[i].skill_name && s.category === beforeSkills[i].category));
check('old category column removed only after the check', !(await hasColumn('skills', 'category')));
check('migration reported the move and the restored links',
  log1.some((m) => m.startsWith('moved ')) && log1.some((m) => m.includes('nsrp_reviewed_by'))
  && log1.some((m) => m.includes('idx_job_seekers_city')) && log1.some((m) => m.includes('idx_users_created_at')), JSON.stringify(log1));
const afterCounts = await counts();
check('row counts unchanged in all 12 tables', JSON.stringify(afterCounts) === JSON.stringify(beforeCounts));
check('the new categories table uses the same text rules as skills',
  (await one(`SELECT COLLATION_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'skill_categories' AND COLUMN_NAME = 'name'`, [DB_NAME]))[0].c
  === (await one(`SELECT COLLATION_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'skills' AND COLUMN_NAME = 'skill_name'`, [DB_NAME]))[0].c);

const log2 = [];
let err2 = null;
try { await phase1(conn, DB_NAME, (m) => log2.push(m)); } catch (e) { err2 = e.message; }
check('running it a second time changes nothing', err2 === null && log2.length === 0, err2 || JSON.stringify(log2));
const listAfter = await call('GET', '/skills', seekerT);
check('GET /skills answer is the same as before the migration',
  JSON.stringify(listAfter.data?.skills) === JSON.stringify(skills), String(listAfter.status));

console.log('5. Phase 2: NSRP answers in their own tables');
const NSRP_ALL = [...store.NSRP_TABLES, 'peso_assessments', 'peso_assessment_programs'];
for (const t of NSRP_ALL) check(`table ${t} exists`, await has('SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [DB_NAME, t]));
check('old JSON columns are gone', !(await hasColumn('job_seekers', 'nsrp_full_data')) && !(await hasColumn('job_seekers', 'peso_assessment')));

// A PESO assessment made through the app (Juan is waiting for review).
const juanId = (await one("SELECT js.id FROM job_seekers js JOIN users u ON u.id = js.user_id WHERE u.email = 'juan.cruz@example.com'"))[0].id;
await call('PUT', `/admin/job-seekers/${juanId}/nsrp-status`, adminT, { nsrp_status: 'for_review' });
const opened = (await call('GET', `/admin/job-seekers/${juanId}/profile`, adminT)).data;
const verify = await call('PUT', `/admin/job-seekers/${juanId}/nsrp-status`, adminT,
  { nsrp_status: 'verified', review_token: opened.review_token, peso_assessment: { programs: ['GIP', 'SPES'], other: 'Livelihood' } });
check('admin verifies Juan with an assessment', verify.status === 200, JSON.stringify(verify.data));
const juanView = (await call('GET', `/admin/job-seekers/${juanId}/profile`, adminT)).data.profile;
check('assessment reads back: programs in order, note, admin email, ISO time',
  JSON.stringify(juanView.peso_assessment?.programs) === '["GIP","SPES"]' && juanView.peso_assessment.other === 'Livelihood'
  && juanView.peso_assessment.assessed_by === 'admin@peso.gov.ph' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(juanView.peso_assessment.assessed_at),
  JSON.stringify(juanView.peso_assessment));
const adminUserId = (await one("SELECT id FROM users WHERE email = 'admin@peso.gov.ph'"))[0].id;
check('the assessing admin is stored as a link to the account', (await one('SELECT assessed_by FROM peso_assessments WHERE job_seeker_id = ?', [juanId]))[0]?.assessed_by === adminUserId);

// Store rules, on a throwaway profile copy inside a transaction that is undone.
const anaId = (await one("SELECT js.id FROM job_seekers js JOIN users u ON u.id = js.user_id WHERE u.email = 'ana.bautista@example.com'"))[0].id;
await conn.beginTransaction();
try {
  const base = await store.loadNsrpFull(conn, anaId);
  await store.saveNsrpFull(conn, anaId, { ...base, disabilities: [], other_skills_checked: [] });
  const empty = await store.loadNsrpFull(conn, anaId);
  check('"answered, nothing ticked" checklists stay empty lists (not "never answered")',
    Array.isArray(empty.disabilities) && empty.disabilities.length === 0 && Array.isArray(empty.other_skills_checked) && empty.other_skills_checked.length === 0);
  const { disabilities, other_skills_checked, ...noLists } = base;
  await store.saveNsrpFull(conn, anaId, noLists);
  const none = await store.loadNsrpFull(conn, anaId);
  check('never-answered checklists stay absent', !('disabilities' in none) && !('other_skills_checked' in none));
  const rows = [{ course: 'BOOKKEEPING', duration: '06/2015-10/2015', institution: 'TESDA', certificate: 'NC III' }, {}, { course: 'WELDING' }];
  await store.saveNsrpFull(conn, anaId, { ...base, training_rows: rows, trainings: 'whatever the app sends is rebuilt' });
  const t = await store.loadNsrpFull(conn, anaId);
  check('training rows keep their order, blank row and missing cells', JSON.stringify(t.training_rows) === JSON.stringify(rows), JSON.stringify(t.training_rows));
  const [[d1]] = await conn.query('SELECT trainings FROM job_seeker_nsrp_details WHERE job_seeker_id = ?', [anaId]);
  check('a summary that differs from the rows is kept as given', d1.trainings === 'whatever the app sends is rebuilt' && t.trainings === d1.trainings);
  await store.saveNsrpFull(conn, anaId, { ...base, training_rows: rows, trainings: 'BOOKKEEPING, 06/2015-10/2015, TESDA, Certificate: NC III\nWELDING' });
  const [[d2]] = await conn.query('SELECT trainings FROM job_seeker_nsrp_details WHERE job_seeker_id = ?', [anaId]);
  const t2 = await store.loadNsrpFull(conn, anaId);
  check('a summary that the rows give is not stored twice (NULL) and is rebuilt on reading',
    d2.trainings === null && t2.trainings === 'BOOKKEEPING, 06/2015-10/2015, TESDA, Certificate: NC III\nWELDING', `${d2.trainings} | ${t2.trainings}`);
  const lang = await store.loadNsrpFull(conn, anaId);
  check('language ticks come back as true/false', Object.values(lang.languages || {}).every((r) => ['read', 'write', 'speak', 'understand'].every((k) => r[k] === undefined || typeof r[k] === 'boolean')));
  check('saving the same answers again writes nothing', (await store.saveNsrpFull(conn, anaId, JSON.parse(JSON.stringify(t2)))) === false);
  await store.saveNsrpFull(conn, anaId, null);
  check('clearing the NSRP answers leaves no rows behind', (await store.loadNsrpFull(conn, anaId)) === null
    && (await one('SELECT COUNT(*) AS n FROM job_seeker_trainings WHERE job_seeker_id = ?', [anaId]))[0].n === 0);
} finally { await conn.rollback(); }
check('the undone changes left Ana as she was', (await store.loadNsrpFull(conn, anaId)) !== null);

console.log('6. Phase 2 migration from the old shape keeps every value');
const ids = (await one('SELECT id FROM job_seekers ORDER BY id')).map((r) => r.id);
const fullsBefore = await store.loadNsrpFullMany(conn, ids);
const assessBefore = await store.loadPesoAssessmentMany(conn, ids);
const fpBefore = new Map();
for (const id of ids) fpBefore.set(id, [await nsrpFingerprint(conn, id, 1), await nsrpFingerprint(conn, id, 2), await nsrpFingerprint(conn, id, 3)].join());
const createdBefore = {};
for (const t of NSRP_ALL) createdBefore[t] = (await one(`SHOW CREATE TABLE ${t}`))[0]['Create Table'];
const updatedBefore = JSON.stringify(await one('SELECT id, updated_at, nsrp_reviewed_hash, nsrp_status FROM job_seekers ORDER BY id'));
const countsBefore2 = await counts();
// Back to the old shape: the answers as JSON inside job_seekers, no NSRP tables.
async function toOldShape(changeFull = (f) => f, changeAssessment = (a) => a) {
  await conn.query('ALTER TABLE job_seekers ADD COLUMN nsrp_full_data JSON NULL AFTER preferred_occupation, ADD COLUMN peso_assessment JSON NULL AFTER nsrp_reviewed_hash');
  for (const id of ids) {
    const f = fullsBefore.get(id);
    const a = assessBefore.get(id);
    await conn.query('UPDATE job_seekers SET nsrp_full_data = ?, peso_assessment = ?, updated_at = updated_at WHERE id = ?',
      [f === null ? null : JSON.stringify(changeFull(f, id)), a === null ? null : JSON.stringify(changeAssessment(a, id)), id]);
  }
  for (const t of [...NSRP_ALL].reverse()) await conn.query(`DROP TABLE IF EXISTS ${t}`);
}
const runPhase2 = async () => {
  const log = [];
  try { await phase2(conn, DB_NAME, (m) => log.push(m)); return { log, err: null }; } catch (e) { return { log, err: e.message }; }
};

await toOldShape((f, id) => (id === anaId ? { ...f, made_up_answer: 'x' } : f));
let r = await runPhase2();
check('an answer with no place in the new tables stops the migration', /no place in the new tables/.test(r.err || '') && /made_up_answer/.test(r.err || ''), r.err || '');
check('...and the old columns were kept', (await hasColumn('job_seekers', 'nsrp_full_data')) && (await hasColumn('job_seekers', 'peso_assessment')));
await conn.query('ALTER TABLE job_seekers DROP COLUMN nsrp_full_data, DROP COLUMN peso_assessment');
for (const t of [...NSRP_ALL].reverse()) await conn.query(`DROP TABLE IF EXISTS ${t}`);

await toOldShape((f) => f, (a) => ({ ...a, assessed_by: 'nobody@example.com' }));
r = await runPhase2();
check('an assessing admin that is not an account stops the migration', /not one account/.test(r.err || ''), r.err || '');
await conn.query('ALTER TABLE job_seekers DROP COLUMN nsrp_full_data, DROP COLUMN peso_assessment');
for (const t of [...NSRP_ALL].reverse()) await conn.query(`DROP TABLE IF EXISTS ${t}`);

await toOldShape();
r = await runPhase2();
check('migration finished without stopping', r.err === null, r.err || '');
check('migration reported the move', r.log.some((m) => m.startsWith('moved the NSRP answers')) && r.log.some((m) => m.startsWith('removed the old columns')), JSON.stringify(r.log));
const fullsAfter = await store.loadNsrpFullMany(conn, ids);
const assessAfter = await store.loadPesoAssessmentMany(conn, ids);
check('every job seeker\'s NSRP answers read back exactly the same',
  ids.every((id) => JSON.stringify(fullsAfter.get(id)) === JSON.stringify(fullsBefore.get(id))));
check('every PESO assessment reads back exactly the same',
  ids.every((id) => JSON.stringify(assessAfter.get(id)) === JSON.stringify(assessBefore.get(id))));
let fpSame = true;
for (const id of ids) {
  if ([await nsrpFingerprint(conn, id, 1), await nsrpFingerprint(conn, id, 2), await nsrpFingerprint(conn, id, 3)].join() !== fpBefore.get(id)) fpSame = false;
}
check('verification fingerprints unchanged (verified profiles stay verified)', fpSame);
check('updated_at, status and verified fingerprint of every profile untouched',
  JSON.stringify(await one('SELECT id, updated_at, nsrp_reviewed_hash, nsrp_status FROM job_seekers ORDER BY id')) === updatedBefore);
check('row counts unchanged', JSON.stringify(await counts()) === JSON.stringify(countsBefore2));
let sameDdl = true;
for (const t of NSRP_ALL) if ((await one(`SHOW CREATE TABLE ${t}`))[0]['Create Table'] !== createdBefore[t]) sameDdl = false;
check('tables made by the migration are the same as in schema.sql', sameDdl);
r = await runPhase2();
check('running it a second time changes nothing', r.err === null && r.log.length === 0, r.err || JSON.stringify(r.log));
const juanAgain = (await call('GET', `/admin/job-seekers/${juanId}/profile`, adminT)).data.profile;
check('the app reads the same profile after the migration', JSON.stringify(juanAgain.nsrp_full_data) === JSON.stringify(juanView.nsrp_full_data)
  && JSON.stringify(juanAgain.peso_assessment) === JSON.stringify(juanView.peso_assessment));

await conn.end();
console.log(`\nNormalization: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
