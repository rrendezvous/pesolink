// ============================================================
// Database normalization (final defense revision, Mr. Babia: "Normalize the tables").
// Run once per database, naming it explicitly: node migrate-normalize.js <database>
//   (npm run migrate:normalize -- <database>). The name never comes from .env, so it cannot run on the wrong one.
// Safe to run again: every step checks the database first and skips what is already done.
//
// Rule (agreed with the server owner): existing records may be MOVED to a better place, but no value changes.
// So every step that moves data first copies it, then checks that every value reads back exactly the same,
// and only then removes the old place. If any value would differ, it stops and removes nothing.
// Make a full backup before running it on a real database.
//
// Phase 1 (this file):
//   1. skill_categories: the category of each skill becomes a row of its own table (3NF); skills.category_id.
//   2. one profile per login: UNIQUE user_id on job_seekers, employers and peso_admins.
//   3. reviewer columns become real links: nsrp_reviewed_by and referral_reviewed_by -> users(id).
//   4. indexes for the searches and reports.
// Phase 2:
//   5. the NSRP Form 1 answers (job_seekers.nsrp_full_data, one JSON column) move into 11 tables: one row per job
//      seeker for the single answers + one table per repeating group (education levels, languages, training,
//      eligibility, license, work rows, occupation / location / disability / Section VIII lists).
//   6. PESO's assessment (job_seekers.peso_assessment, JSON with the admin's email as text) moves into
//      peso_assessments (admin = link to the account) + peso_assessment_programs.
//   Every profile is read back from the new tables and compared with the old column before the old columns go:
//   every answer, the assessment, the verification fingerprints (so PESO-verified profiles stay verified) and
//   every other job_seekers column must be the same. Otherwise nothing is removed.
// ============================================================
require('dotenv').config();
const mysql = require('mysql2/promise');
const { nsrpTableStatements } = require('./services/nsrpTables');
const store = require('./services/nsrpStore');
const { fingerprintOf } = require('./services/nsrpReview');
const { section8Ticks } = require('./services/section8Skills');

// The NSRP Section VIII-related group is shown first in the app; the rest follow in name order.
const FIRST_CATEGORY = 'NSRP Section VIII-related skills';

async function exists(conn, sql, params) {
  const [rows] = await conn.query(sql, params);
  return rows.length > 0;
}
const hasColumn = (conn, db, table, column) => exists(conn,
  'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [db, table, column]);
const hasTable = (conn, db, table) => exists(conn,
  'SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [db, table]);
const hasIndex = (conn, db, table, name) => exists(conn,
  'SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ?', [db, table, name]);
const hasConstraint = (conn, db, table, name) => exists(conn,
  'SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND CONSTRAINT_NAME = ?', [db, table, name]);

async function counts(conn) {
  const tables = ['users', 'job_seekers', 'employers', 'peso_admins', 'skills', 'job_seeker_skills', 'job_posts',
    'job_required_skills', 'job_applications', 'application_status_history', 'notifications', 'uploaded_nsrp_forms'];
  const out = {};
  for (const t of tables) out[t] = (await conn.query(`SELECT COUNT(*) AS n FROM \`${t}\``))[0][0].n;
  return out;
}

function stop(message) {
  const err = new Error(message);
  err.stopMigration = true;
  throw err;
}

async function phase1(conn, db, log) {
  // Checks first: adding the rules must not need any change to existing records.
  for (const t of ['job_seekers', 'employers', 'peso_admins']) {
    const [[d]] = await conn.query(`SELECT COUNT(*) AS n FROM (SELECT user_id FROM ${t} GROUP BY user_id HAVING COUNT(*) > 1) x`);
    if (d.n > 0) stop(`${t}: ${d.n} login(s) have two or more profiles. Nothing was changed; ask the developer.`);
  }
  const [[o1]] = await conn.query(`SELECT COUNT(*) AS n FROM job_seekers js LEFT JOIN users u ON u.id = js.nsrp_reviewed_by
    WHERE js.nsrp_reviewed_by IS NOT NULL AND u.id IS NULL`);
  const [[o2]] = await conn.query(`SELECT COUNT(*) AS n FROM job_applications ja LEFT JOIN users u ON u.id = ja.referral_reviewed_by
    WHERE ja.referral_reviewed_by IS NOT NULL AND u.id IS NULL`);
  if (o1.n || o2.n) stop(`Reviewer columns point to missing users (${o1.n} profiles, ${o2.n} applications). Nothing was changed.`);

  // 1. Skill categories. The new table uses the same text collation as the skills table, so names compare
  // the same way on any server (MySQL 8 servers often default to utf8mb4_0900_ai_ci).
  const [[coll]] = await conn.query(`SELECT CHARACTER_SET_NAME AS cs, COLLATION_NAME AS co FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'skills' AND COLUMN_NAME = 'skill_name'`, [db]);
  if (!(await hasTable(conn, db, 'skill_categories'))) {
    await conn.query(`CREATE TABLE skill_categories (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(50) NOT NULL UNIQUE,
      sort_order INT NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) DEFAULT CHARACTER SET ${coll.cs} COLLATE ${coll.co}`);
    log(`created skill_categories (${coll.co})`);
  } else {
    const [[have]] = await conn.query(`SELECT COLLATION_NAME AS co FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'skill_categories' AND COLUMN_NAME = 'name'`, [db]);
    if (have.co !== coll.co) {
      await conn.query(`ALTER TABLE skill_categories CONVERT TO CHARACTER SET ${coll.cs} COLLATE ${coll.co}`);
      log(`skill_categories text collation set to ${coll.co}`);
    }
  }
  if (await hasColumn(conn, db, 'skills', 'category')) {
    const [before] = await conn.query('SELECT id, skill_name, category FROM skills ORDER BY id');
    const names = [...new Set(before.map((s) => s.category).filter((c) => c !== null))].sort((a, b) => a.localeCompare(b));
    const ordered = names.includes(FIRST_CATEGORY) ? [FIRST_CATEGORY, ...names.filter((n) => n !== FIRST_CATEGORY)] : names;
    for (const [i, name] of ordered.entries()) {
      await conn.query('INSERT IGNORE INTO skill_categories (name, sort_order) VALUES (?, ?)', [name, i]);
    }
    if (!(await hasColumn(conn, db, 'skills', 'category_id'))) {
      await conn.query('ALTER TABLE skills ADD COLUMN category_id INT NULL AFTER skill_name');
    }
    await conn.query('UPDATE skills s JOIN skill_categories c ON c.name = s.category SET s.category_id = c.id WHERE s.category IS NOT NULL');
    // Every skill must read back the very same category name before the old column goes.
    const [after] = await conn.query(`SELECT s.id, s.skill_name, c.name AS category FROM skills s
      LEFT JOIN skill_categories c ON c.id = s.category_id ORDER BY s.id`);
    const same = before.length === after.length
      && before.every((b, i) => after[i].id === b.id && after[i].skill_name === b.skill_name && after[i].category === b.category);
    if (!same) stop('Skill categories did not read back exactly. The old category column was kept; nothing was removed.');
    await conn.query('ALTER TABLE skills DROP COLUMN category');
    log(`moved ${before.length} skill categories into skill_categories (${ordered.length} categories; all read back the same)`);
  }
  if (!(await hasConstraint(conn, db, 'skills', 'fk_skills_category'))) {
    await conn.query('ALTER TABLE skills ADD CONSTRAINT fk_skills_category FOREIGN KEY (category_id) REFERENCES skill_categories(id) ON DELETE SET NULL');
    log('linked skills.category_id to skill_categories');
  }

  // 2. One profile per login
  for (const t of ['job_seekers', 'employers', 'peso_admins']) {
    const name = `uq_${t}_user`;
    if (!(await hasIndex(conn, db, t, name))) {
      await conn.query(`ALTER TABLE ${t} ADD UNIQUE KEY ${name} (user_id)`);
      log(`${t}: one profile per login (unique user_id)`);
    }
  }

  // 3. Reviewer columns as real links (a deleted user leaves the column empty, as for approved_by)
  if (!(await hasConstraint(conn, db, 'job_seekers', 'fk_job_seekers_reviewed_by'))) {
    await conn.query(`ALTER TABLE job_seekers ADD CONSTRAINT fk_job_seekers_reviewed_by
      FOREIGN KEY (nsrp_reviewed_by) REFERENCES users(id) ON DELETE SET NULL`);
    log('linked job_seekers.nsrp_reviewed_by to users');
  }
  if (!(await hasConstraint(conn, db, 'job_applications', 'fk_applications_reviewed_by'))) {
    await conn.query(`ALTER TABLE job_applications ADD CONSTRAINT fk_applications_reviewed_by
      FOREIGN KEY (referral_reviewed_by) REFERENCES users(id) ON DELETE SET NULL`);
    log('linked job_applications.referral_reviewed_by to users');
  }

  // 4. Indexes for searches and reports
  const indexes = [
    ['job_seekers', 'idx_job_seekers_nsrp_status', 'nsrp_status'],
    ['job_seekers', 'idx_job_seekers_city', 'city'],
    ['job_posts', 'idx_job_posts_location', 'location'],
    ['job_posts', 'idx_job_posts_posted_at', 'posted_at'],
    ['users', 'idx_users_created_at', 'created_at'],
    ['application_status_history', 'idx_history_changed_at', 'changed_at'],
    ['uploaded_nsrp_forms', 'idx_uploads_uploaded_at', 'uploaded_at'],
  ];
  for (const [t, name, col] of indexes) {
    if (!(await hasIndex(conn, db, t, name))) {
      await conn.query(`CREATE INDEX ${name} ON ${t}(${col})`);
      log(`index ${name}`);
    }
  }
}

// Empty answers ('' / null / missing, empty lists and groups) count as the same empty answer; every other value
// must be identical (no trimming, no case change; ticks true/false kept).
function canon(v) {
  if (v === null || v === undefined || v === '') return undefined;
  if (Array.isArray(v)) {
    const a = v.map(canon).filter((x) => x !== undefined);
    return a.length ? a : undefined;
  }
  if (typeof v === 'object') {
    const e = Object.keys(v).sort().map((k) => [k, canon(v[k])]).filter(([, x]) => x !== undefined);
    return e.length ? Object.fromEntries(e) : undefined;
  }
  return v;
}
const sameAnswers = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
const stable = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));
const parseJson = (v) => (v === null || v === undefined ? null : typeof v === 'object' ? v : JSON.parse(v));

async function phase2(conn, db, log) {
  const [[coll]] = await conn.query(`SELECT CHARACTER_SET_NAME AS cs, COLLATION_NAME AS co FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'skills' AND COLUMN_NAME = 'skill_name'`, [db]);
  const allTables = [...store.NSRP_TABLES, 'peso_assessments', 'peso_assessment_programs'];
  const missingTables = [];
  for (const t of allTables) if (!(await hasTable(conn, db, t))) missingTables.push(t);
  for (const sql of nsrpTableStatements(`DEFAULT CHARSET=${coll.cs} COLLATE=${coll.co}`)) await conn.query(sql);
  if (missingTables.length) log(`created ${missingTables.length} NSRP tables (${coll.co})`);

  const hasFull = await hasColumn(conn, db, 'job_seekers', 'nsrp_full_data');
  const hasAssessment = await hasColumn(conn, db, 'job_seekers', 'peso_assessment');
  if (!hasFull && !hasAssessment) return;
  if (!hasFull || !hasAssessment) stop('Only one of the old NSRP columns is left. Nothing was changed; ask the developer.');

  const [profiles] = await conn.query('SELECT * FROM job_seekers ORDER BY id');
  const olds = profiles.map((p) => ({ id: p.id, full: parseJson(p.nsrp_full_data), assessment: parseJson(p.peso_assessment) }));

  // Checks first: every answer must have a place in the new tables, every assessing admin must be an account.
  const problems = [];
  for (const o of olds) {
    const keys = [...store.unknownKeys(o.full), ...store.unknownAssessmentKeys(o.assessment)];
    if (keys.length) problems.push(`job seeker ${o.id}: ${keys.join(', ')}`);
    if (o.full !== null && (typeof o.full !== 'object' || Array.isArray(o.full))) problems.push(`job seeker ${o.id}: NSRP data is not a form`);
    if (o.assessment?.assessed_by) {
      const [users] = await conn.query('SELECT id FROM users WHERE email = ?', [o.assessment.assessed_by]);
      if (users.length !== 1) problems.push(`job seeker ${o.id}: assessing admin ${o.assessment.assessed_by} is not one account`);
    }
  }
  if (problems.length) stop(`Some NSRP answers have no place in the new tables. Nothing was changed.\n  ${problems.slice(0, 20).join('\n  ')}`);

  // Fingerprints of every profile before the move (all 3 versions), from the old column.
  const [skillRows] = await conn.query('SELECT job_seeker_id, skill_id, proficiency_level FROM job_seeker_skills ORDER BY job_seeker_id, skill_id');
  const skillsOf = (id) => skillRows.filter((r) => r.job_seeker_id === id);
  const fpBefore = new Map(profiles.map((p) => [p.id, [1, 2, 3].map((v) => fingerprintOf(p, skillsOf(p.id), v))]));
  const otherColumns = (p) => { const { nsrp_full_data: a, peso_assessment: b, ...rest } = p; return stable(rest); };
  const restBefore = new Map(profiles.map((p) => [p.id, otherColumns(p)]));

  await conn.beginTransaction();
  try {
    // A copy left by an earlier stopped run is replaced (the old columns are still the source).
    for (const t of [...allTables].reverse()) await conn.query(`DELETE FROM ${t}`);
    for (const o of olds) {
      await store.saveNsrpFull(conn, o.id, o.full, { touch: false });
      if (o.assessment !== null) await store.savePesoAssessment(conn, o.id, o.assessment);
    }
    // Read everything back through the same code the app uses.
    const ids = olds.map((o) => o.id);
    const fulls = await store.loadNsrpFullMany(conn, ids);
    const assessments = await store.loadPesoAssessmentMany(conn, ids);
    const [after] = await conn.query('SELECT * FROM job_seekers ORDER BY id');
    const bad = [];
    let exact = 0;
    for (const o of olds) {
      const full = fulls.get(o.id);
      if ((o.full === null) !== (full === null) || !sameAnswers(o.full, full)) bad.push(`job seeker ${o.id}: NSRP answers differ`);
      else if (o.full !== null && stable(o.full) === stable(full)) exact += 1;
      if (stable(o.assessment) !== stable(assessments.get(o.id))) bad.push(`job seeker ${o.id}: PESO assessment differs`);
      if (section8Ticks(o.full).join() !== section8Ticks(full).join()) bad.push(`job seeker ${o.id}: Section VIII skills for matching differ`);
      // The app tells "answered, nothing ticked" from "never answered" for these (and shows the language grid
      // only when there is one): they must come back the same, not only as an empty answer.
      for (const key of ['disabilities', 'other_skills_checked']) {
        if (Array.isArray(o.full?.[key]) !== Array.isArray(full?.[key])) bad.push(`job seeker ${o.id}: ${key} (answered or not) differs`);
      }
      if (Boolean(o.full?.languages) !== Boolean(full?.languages)) bad.push(`job seeker ${o.id}: language grid (given or not) differs`);
      const row = after.find((r) => r.id === o.id);
      if (!row || otherColumns(row) !== restBefore.get(o.id)) bad.push(`job seeker ${o.id}: other profile columns changed`);
      const fpAfter = [1, 2, 3].map((v) => fingerprintOf({ ...row, nsrp_full_data: full }, skillsOf(o.id), v));
      if (fpAfter.join() !== fpBefore.get(o.id).join()) bad.push(`job seeker ${o.id}: verification fingerprint differs`);
    }
    if (bad.length) stop(`Moved NSRP answers did not read back the same. Nothing was removed.\n  ${bad.slice(0, 20).join('\n  ')}`);
    await conn.commit();
    const withData = olds.filter((o) => o.full !== null).length;
    log(`moved the NSRP answers of ${withData} job seekers (${olds.length - withData} had none): all read back the same `
      + `(${exact} identical to the letter, ${withData - exact} differ only by empty answers left out); fingerprints unchanged`);
    log(`moved ${olds.filter((o) => o.assessment !== null).length} PESO assessments (admin linked to the account); all read back the same`);
  } catch (err) {
    await conn.rollback();
    throw err;
  }
  await conn.query('ALTER TABLE job_seekers DROP COLUMN nsrp_full_data, DROP COLUMN peso_assessment');
  log('removed the old columns job_seekers.nsrp_full_data and job_seekers.peso_assessment');
}

async function main() {
  const db = process.argv[2];
  if (!db || !/^[A-Za-z0-9_]+$/.test(db)) { console.error('Usage: node migrate-normalize.js <database name>'); process.exit(1); }
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', database: db,
  });
  const log = (m) => console.log(`  - ${m}`);
  try {
    const before = await counts(conn);
    console.log(`Normalizing ${db}`);
    await phase1(conn, db, log);
    await phase2(conn, db, log);
    const after = await counts(conn);
    const changed = Object.keys(before).filter((t) => before[t] !== after[t]);
    if (changed.length) stop(`Row counts changed in: ${changed.join(', ')}`);
    console.log(`Done. Row counts unchanged in all ${Object.keys(before).length} tables.`);
  } catch (err) {
    console.error(err.stopMigration ? `STOPPED: ${err.message}` : `ERROR: ${err.message}`);
    process.exitCode = 1;
  } finally {
    await conn.end();
  }
}

if (require.main === module) main();
module.exports = { phase1, phase2, canon };
