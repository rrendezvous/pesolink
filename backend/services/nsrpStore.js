'use strict';

// ============================================================
// NSRP Form 1 answers in their own tables (database normalization, phase 2; Mr. Babia: "Normalize the tables").
// Before: one JSON column (job_seekers.nsrp_full_data) held the whole form, with repeating groups (education
// levels, languages, training / eligibility / license / work rows, occupation and location lists) inside it,
// and job_seekers.peso_assessment held PESO's "For use of PESO only" answers with the admin's email as text.
// Now: one table per repeating group, one row per job seeker for the single answers, and the assessment
// links to the admin's account.
//
// The rest of the backend and the app still see the very same object (`nsrp_full_data`, `peso_assessment`):
// loadNsrp() builds it from the tables and saveNsrpFull() / savePesoAssessment() split it into them.
//
// Summary texts (trainings, work_experience, language_proficiency, the education lines, the occupation and
// location lists as text) are built from the rows (services/nsrpForm.js normalizeNsrpProfile), so they are not
// stored twice: the column keeps a text only when it is NOT what the rows give (an older free-text answer
// typed before the form had rows). NULL means "build it from the rows".
// ============================================================
const { normalizeNsrpProfile } = require('./nsrpForm');

// Single answers: one column each in job_seeker_nsrp_details.
const DETAIL_FIELDS = [
  'suffix', 'place_of_birth', 'religion', 'height', 'weight', 'tin', 'gsis_sss_no', 'pagibig_no', 'philhealth_no',
  'email_address', 'landline_number', 'cell_phone_number', 'house_street', 'village', 'barangay',
  'disability', 'disability_other', 'employment_type', 'employment_type_other', 'terminated_abroad_country',
  'looking_for_work', 'looking_duration', 'willing_to_work_immediately', 'available_when', 'availability',
  'four_ps_beneficiary', 'household_id', 'preferred_work_location', 'expected_salary', 'passport_number',
  'passport_expiry', 'other_skills', 'other_skills_acquired', 'other_skills_other',
];
// Summaries built from the rows; stored only when different from what the rows give.
const SUMMARY_FIELDS = [
  'language_dialect', 'language_proficiency', 'elementary_background', 'secondary_background',
  'tertiary_background', 'graduate_studies_background', 'trainings', 'eligibility_license', 'work_experience',
  'preferred_occupations', 'preferred_local_locations', 'preferred_overseas_locations',
];
const EDUCATION_LEVELS = ['elementary', 'secondary', 'tertiary', 'graduate'];
const EDUCATION_FIELDS = ['school', 'course', 'year_graduated', 'level_reached', 'year_last_attended', 'awards'];
const LANGUAGE_KEYS = ['english', 'filipino', 'other'];
const LANGUAGE_TICKS = ['read', 'write', 'speak', 'understand'];
// Form tables (rows kept in their order, blank rows included, so nothing moves).
const ROW_TABLES = {
  training_rows: { table: 'job_seeker_trainings', fields: ['course', 'duration', 'institution', 'certificate'] },
  eligibility_rows: { table: 'job_seeker_eligibilities', fields: ['eligibility', 'rating', 'exam_date'] },
  license_rows: { table: 'job_seeker_licenses', fields: ['license', 'valid_until'] },
  work_rows: { table: 'job_seeker_work_experience', fields: ['company', 'address', 'position', 'dates', 'status'] },
};
// Simple lists (items kept in their order, blank items included).
const LISTS = {
  preferred_occupation_list: { table: 'job_seeker_preferred_occupations', column: 'occupation' },
  local_location_list: { table: 'job_seeker_preferred_locations', column: 'location', type: 'local' },
  overseas_location_list: { table: 'job_seeker_preferred_locations', column: 'location', type: 'overseas' },
  disabilities: { table: 'job_seeker_disabilities', column: 'disability' },
  other_skills_checked: { table: 'job_seeker_section8_skills', column: 'skill_name' },
};
// Checklists where "answered, nothing ticked" ([]) differs from "never answered" (no list): kept as a flag.
const ANSWERED_FLAGS = { disabilities: 'disabilities_answered', other_skills_checked: 'section8_answered' };
const NSRP_TABLES = ['job_seeker_nsrp_details', 'job_seeker_education', 'job_seeker_languages',
  ...new Set([...Object.values(ROW_TABLES), ...Object.values(LISTS)].map((t) => t.table))];
const KNOWN_KEYS = new Set([...DETAIL_FIELDS, ...SUMMARY_FIELDS, 'education', 'languages', ...Object.keys(ROW_TABLES), ...Object.keys(LISTS)]);
const ASSESSMENT_KEYS = new Set(['programs', 'other', 'assessed_by', 'assessed_at']);

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const asText = (v) => (v === undefined || v === null ? null : String(v));
const parse = (v) => {
  if (v === undefined || v === null) return null;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return null; }
};

/** What the rows give for each summary (only for summaries the rows can build). */
function summariesFromRows(full) {
  const rowsOnly = { ...full };
  for (const k of SUMMARY_FIELDS) delete rowsOnly[k];
  const built = normalizeNsrpProfile({ nsrp_full_data: rowsOnly }).nsrp_full_data;
  const out = {};
  for (const k of SUMMARY_FIELDS) if (built[k] !== undefined) out[k] = built[k];
  return out;
}

/**
 * Splits one NSRP object into table rows. Keys the form does not have are left out (they were never shown
 * or used by the app); migrate-normalize.js refuses to move a profile that has any.
 */
function toRows(full) {
  if (!isObject(full)) return null;
  const built = summariesFromRows(full);
  const details = {};
  for (const k of DETAIL_FIELDS) details[k] = asText(full[k]);
  for (const k of SUMMARY_FIELDS) {
    const given = asText(full[k]);
    if (built[k] === undefined) details[k] = given;
    else if (given === built[k]) details[k] = null; // the rows give it: not stored twice
    else details[k] = given === null ? '' : given; // an answer that differs from the rows is kept as is
  }
  const education = [];
  if (isObject(full.education)) {
    for (const level of EDUCATION_LEVELS) {
      const row = full.education[level];
      if (isObject(row)) education.push([level, ...EDUCATION_FIELDS.map((f) => asText(row[f]))]);
    }
  }
  const languages = [];
  if (isObject(full.languages)) {
    for (const key of LANGUAGE_KEYS) {
      const row = full.languages[key];
      if (!isObject(row)) continue;
      languages.push([key, asText(row.name), ...LANGUAGE_TICKS.map((t) => (row[t] === undefined || row[t] === null ? null : (row[t] ? 1 : 0)))]);
    }
  }
  const rows = {};
  for (const [key, { fields }] of Object.entries(ROW_TABLES)) {
    rows[key] = (Array.isArray(full[key]) ? full[key] : [])
      .map((row, i) => [i, ...fields.map((f) => (isObject(row) ? asText(row[f]) : null))]);
  }
  const lists = {};
  for (const key of Object.keys(LISTS)) {
    lists[key] = (Array.isArray(full[key]) ? full[key] : []).map((item, i) => [i, asText(item)]);
  }
  for (const [key, flag] of Object.entries(ANSWERED_FLAGS)) details[flag] = Array.isArray(full[key]) ? 1 : null;
  return { details, education, languages, rows, lists };
}

async function inIds(queryable, sql, ids) {
  if (!ids.length) return [];
  const [rows] = await queryable.query(sql, [ids]);
  return rows;
}
const groupBy = (rows) => {
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.job_seeker_id)) map.set(r.job_seeker_id, []);
    map.get(r.job_seeker_id).push(r);
  }
  return map;
};

/** NSRP data of many job seekers: Map id -> object (null when the job seeker has no NSRP data saved). */
async function loadNsrpFullMany(queryable, ids) {
  const unique = [...new Set(ids.filter((id) => id !== null && id !== undefined))];
  const out = new Map(unique.map((id) => [id, null]));
  if (!unique.length) return out;
  const details = await inIds(queryable, 'SELECT * FROM job_seeker_nsrp_details WHERE job_seeker_id IN (?)', unique);
  const education = groupBy(await inIds(queryable, 'SELECT * FROM job_seeker_education WHERE job_seeker_id IN (?)', unique));
  const languages = groupBy(await inIds(queryable, 'SELECT * FROM job_seeker_languages WHERE job_seeker_id IN (?)', unique));
  const rowSets = {};
  for (const [key, { table }] of Object.entries(ROW_TABLES)) {
    rowSets[key] = groupBy(await inIds(queryable, `SELECT * FROM ${table} WHERE job_seeker_id IN (?) ORDER BY row_no`, unique));
  }
  const listSets = {};
  const listTables = [...new Set(Object.values(LISTS).map((l) => l.table))];
  const listRows = {};
  for (const table of listTables) {
    listRows[table] = await inIds(queryable, `SELECT * FROM ${table} WHERE job_seeker_id IN (?) ORDER BY position`, unique);
  }
  for (const [key, { table, type }] of Object.entries(LISTS)) {
    listSets[key] = groupBy(listRows[table].filter((r) => type === undefined || r.location_type === type));
  }

  for (const d of details) {
    const id = d.job_seeker_id;
    const full = {};
    for (const k of [...DETAIL_FIELDS, ...SUMMARY_FIELDS]) if (d[k] !== null) full[k] = d[k];
    const edu = education.get(id);
    if (edu) {
      full.education = {};
      for (const level of EDUCATION_LEVELS) {
        const row = edu.find((r) => r.level === level);
        if (!row) continue;
        full.education[level] = {};
        for (const f of EDUCATION_FIELDS) if (row[f] !== null) full.education[level][f] = row[f];
      }
    }
    const langs = languages.get(id);
    if (langs) {
      full.languages = {};
      for (const key of LANGUAGE_KEYS) {
        const row = langs.find((r) => r.language === key);
        if (!row) continue;
        full.languages[key] = {};
        if (row.name !== null) full.languages[key].name = row.name;
        for (const t of LANGUAGE_TICKS) if (row[`can_${t}`] !== null) full.languages[key][t] = row[`can_${t}`] === 1;
      }
    }
    for (const [key, { fields }] of Object.entries(ROW_TABLES)) {
      const list = rowSets[key].get(id);
      if (!list) continue;
      full[key] = list.map((r) => {
        const row = {};
        for (const f of fields) if (r[f] !== null) row[f] = r[f];
        return row;
      });
    }
    for (const [key, { column }] of Object.entries(LISTS)) {
      const list = listSets[key].get(id);
      if (list) full[key] = list.map((r) => r[column]);
      else if (ANSWERED_FLAGS[key] && d[ANSWERED_FLAGS[key]] === 1) full[key] = [];
    }
    // Summaries not stored: built from the rows, the same way the app saved them.
    const built = summariesFromRows(full);
    for (const k of SUMMARY_FIELDS) if (d[k] === null && built[k] !== undefined) full[k] = built[k];
    out.set(id, full);
  }
  return out;
}

async function loadNsrpFull(queryable, id) {
  return (await loadNsrpFullMany(queryable, [id])).get(id) ?? null;
}

/** PESO's "For use of PESO only" answers: Map id -> { programs, other, assessed_by (email), assessed_at } or null. */
async function loadPesoAssessmentMany(queryable, ids) {
  const unique = [...new Set(ids.filter((id) => id !== null && id !== undefined))];
  const out = new Map(unique.map((id) => [id, null]));
  if (!unique.length) return out;
  // assessed_at is kept in UTC and given back in the same ISO form it was made with (2026-11-02T03:27:05.568Z).
  const rows = await inIds(queryable,
    `SELECT pa.job_seeker_id, pa.other, u.email AS assessed_by,
            CONCAT(DATE_FORMAT(pa.assessed_at, '%Y-%m-%dT%H:%i:%s.'), LPAD(FLOOR(MICROSECOND(pa.assessed_at) / 1000), 3, '0'), 'Z') AS assessed_at,
            pa.assessed_at IS NULL AS no_time
     FROM peso_assessments pa LEFT JOIN users u ON u.id = pa.assessed_by
     WHERE pa.job_seeker_id IN (?)`, unique);
  const programs = groupBy(await inIds(queryable,
    'SELECT * FROM peso_assessment_programs WHERE job_seeker_id IN (?) ORDER BY position', unique));
  for (const r of rows) {
    out.set(r.job_seeker_id, {
      programs: (programs.get(r.job_seeker_id) || []).map((p) => p.program),
      other: r.other,
      assessed_by: r.assessed_by ?? null,
      assessed_at: r.no_time ? null : r.assessed_at,
    });
  }
  return out;
}

/** Adds nsrp_full_data and peso_assessment to job_seekers rows (read with SELECT js.* or SELECT *), in place. */
async function attachNsrp(queryable, rows, idKey = 'id') {
  const list = Array.isArray(rows) ? rows : [rows];
  const ids = list.filter(Boolean).map((r) => r[idKey]);
  if (!ids.length) return rows;
  const full = await loadNsrpFullMany(queryable, ids);
  const assessments = await loadPesoAssessmentMany(queryable, ids);
  for (const r of list) {
    if (!r) continue;
    r.nsrp_full_data = full.get(r[idKey]) ?? null;
    r.peso_assessment = assessments.get(r[idKey]) ?? null;
  }
  return rows;
}

async function deleteNsrpRows(conn, id) {
  for (const table of [...NSRP_TABLES].reverse()) await conn.query(`DELETE FROM ${table} WHERE job_seeker_id = ?`, [id]);
}

/**
 * Saves one job seeker's NSRP data (the same object the app sends; null clears it). Call inside the caller's
 * transaction, after the job seeker row lock. Nothing is written when the data is the same as saved.
 * job_seekers.updated_at is set when something changed, unless { touch: false }.
 * Returns true when something changed.
 */
async function saveNsrpFull(conn, id, full, { touch = true } = {}) {
  const next = toRows(parse(full));
  const current = toRows(await loadNsrpFull(conn, id));
  if (JSON.stringify(next) === JSON.stringify(current)) return false;
  await deleteNsrpRows(conn, id);
  if (next) {
    const cols = [...DETAIL_FIELDS, ...SUMMARY_FIELDS, ...Object.values(ANSWERED_FLAGS)];
    await conn.query(`INSERT INTO job_seeker_nsrp_details (job_seeker_id, ${cols.join(', ')}) VALUES (?)`,
      [[id, ...cols.map((k) => next.details[k])]]);
    if (next.education.length) {
      await conn.query(`INSERT INTO job_seeker_education (job_seeker_id, level, ${EDUCATION_FIELDS.join(', ')}) VALUES ?`,
        [next.education.map((r) => [id, ...r])]);
    }
    if (next.languages.length) {
      await conn.query(`INSERT INTO job_seeker_languages (job_seeker_id, language, name, ${LANGUAGE_TICKS.map((t) => `can_${t}`).join(', ')}) VALUES ?`,
        [next.languages.map((r) => [id, ...r])]);
    }
    for (const [key, { table, fields }] of Object.entries(ROW_TABLES)) {
      if (next.rows[key].length) {
        await conn.query(`INSERT INTO ${table} (job_seeker_id, row_no, ${fields.join(', ')}) VALUES ?`,
          [next.rows[key].map((r) => [id, ...r])]);
      }
    }
    for (const [key, { table, column, type }] of Object.entries(LISTS)) {
      if (!next.lists[key].length) continue;
      if (type) {
        await conn.query(`INSERT INTO ${table} (job_seeker_id, location_type, position, ${column}) VALUES ?`,
          [next.lists[key].map(([pos, value]) => [id, type, pos, value])]);
      } else {
        await conn.query(`INSERT INTO ${table} (job_seeker_id, position, ${column}) VALUES ?`,
          [next.lists[key].map(([pos, value]) => [id, pos, value])]);
      }
    }
  }
  // The profile counts as updated (as when the form was one column of job_seekers). The migration moves
  // data without touching it (touch: false).
  if (touch) await conn.query('UPDATE job_seekers SET updated_at = CURRENT_TIMESTAMP WHERE id = ?', [id]);
  return true;
}

/** ISO time made by new Date().toISOString() -> 'YYYY-MM-DD HH:MM:SS.mmm' (UTC), or null when it is not one. */
function isoToUtc(iso) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2}\.\d{3})Z$/.exec(String(iso ?? ''));
  return m ? `${m[1]} ${m[2]}` : null;
}

/**
 * Saves PESO's assessment ({ programs, other, assessed_by: admin email, assessed_at: ISO time }); null clears it.
 * The admin is stored as a link to the account (the email is read back through it).
 */
async function savePesoAssessment(conn, id, assessment) {
  await conn.query('DELETE FROM peso_assessment_programs WHERE job_seeker_id = ?', [id]);
  await conn.query('DELETE FROM peso_assessments WHERE job_seeker_id = ?', [id]);
  const a = parse(assessment);
  if (!isObject(a)) return;
  let adminId = null;
  if (a.assessed_by) {
    const [[user]] = await conn.query('SELECT id FROM users WHERE email = ?', [a.assessed_by]);
    adminId = user ? user.id : null;
  }
  await conn.query('INSERT INTO peso_assessments (job_seeker_id, other, assessed_by, assessed_at) VALUES (?, ?, ?, ?)',
    [id, a.other === undefined || a.other === null ? null : String(a.other), adminId, isoToUtc(a.assessed_at)]);
  const programs = Array.isArray(a.programs) ? a.programs : [];
  if (programs.length) {
    await conn.query('INSERT INTO peso_assessment_programs (job_seeker_id, position, program) VALUES ?',
      [programs.map((p, i) => [id, i, String(p)])]);
  }
}

/** Keys of an NSRP object that the tables do not hold (used by the migration to refuse to lose anything). */
function unknownKeys(full) {
  const out = [];
  if (!isObject(full)) return out;
  for (const k of Object.keys(full)) {
    if (!KNOWN_KEYS.has(k)) { out.push(k); continue; }
    const v = full[k];
    if ([...DETAIL_FIELDS, ...SUMMARY_FIELDS].includes(k) && v !== null && typeof v !== 'string') out.push(`${k} (not text)`);
    if (k === 'education' && v !== undefined && v !== null) {
      if (!isObject(v)) out.push('education (not a group)');
      else {
        for (const [level, row] of Object.entries(v)) {
          if (!EDUCATION_LEVELS.includes(level)) out.push(`education.${level}`);
          else if (row !== null && !isObject(row)) out.push(`education.${level} (not a row)`);
          else for (const [f, x] of Object.entries(row || {})) {
            if (!EDUCATION_FIELDS.includes(f)) out.push(`education.${level}.${f}`);
            else if (x !== null && typeof x !== 'string') out.push(`education.${level}.${f} (not text)`);
          }
        }
      }
    }
    if (k === 'languages' && v !== undefined && v !== null) {
      if (!isObject(v)) out.push('languages (not a group)');
      else {
        for (const [lang, row] of Object.entries(v)) {
          if (!LANGUAGE_KEYS.includes(lang)) out.push(`languages.${lang}`);
          else if (row !== null && !isObject(row)) out.push(`languages.${lang} (not a row)`);
          else for (const [f, x] of Object.entries(row || {})) {
            if (f === 'name') { if (x !== null && typeof x !== 'string') out.push(`languages.${lang}.name (not text)`); }
            else if (!LANGUAGE_TICKS.includes(f)) out.push(`languages.${lang}.${f}`);
            else if (x !== null && typeof x !== 'boolean') out.push(`languages.${lang}.${f} (not a tick)`);
          }
        }
      }
    }
    if (ROW_TABLES[k] && v !== undefined && v !== null) {
      if (!Array.isArray(v)) out.push(`${k} (not a list)`);
      else v.forEach((row, i) => {
        if (!isObject(row)) { out.push(`${k}[${i}] (not a row)`); return; }
        for (const [f, x] of Object.entries(row)) {
          if (!ROW_TABLES[k].fields.includes(f)) out.push(`${k}[${i}].${f}`);
          else if (x !== null && typeof x !== 'string') out.push(`${k}[${i}].${f} (not text)`);
        }
      });
    }
    if (LISTS[k] && v !== undefined && v !== null) {
      if (!Array.isArray(v)) out.push(`${k} (not a list)`);
      else v.forEach((x, i) => { if (x !== null && typeof x !== 'string') out.push(`${k}[${i}] (not text)`); });
    }
  }
  return out;
}

function unknownAssessmentKeys(a) {
  if (a === null || a === undefined) return [];
  if (!isObject(a)) return ['peso_assessment (not a group)'];
  const out = Object.keys(a).filter((k) => !ASSESSMENT_KEYS.has(k));
  if (a.programs !== undefined && (!Array.isArray(a.programs) || a.programs.some((p) => typeof p !== 'string'))) out.push('programs (not a list of text)');
  if (a.other !== undefined && a.other !== null && typeof a.other !== 'string') out.push('other (not text)');
  if (a.assessed_at !== undefined && a.assessed_at !== null && !isoToUtc(a.assessed_at)) out.push('assessed_at (not an ISO time)');
  return out;
}

module.exports = {
  NSRP_TABLES, DETAIL_FIELDS, SUMMARY_FIELDS, ANSWERED_FLAGS, EDUCATION_FIELDS, ROW_TABLES, LISTS,
  loadNsrpFull, loadNsrpFullMany, loadPesoAssessmentMany, attachNsrp,
  saveNsrpFull, savePesoAssessment, deleteNsrpRows, unknownKeys, unknownAssessmentKeys, toRows,
};
