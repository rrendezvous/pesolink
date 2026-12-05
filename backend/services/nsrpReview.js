'use strict';

// ============================================================
// One-time PESO verification of the job seeker's NSRP profile
// NSRP status (PESO Admin): not_submitted -> submitted -> for_review -> verified | needs_revision
// - A verified seeker can apply to any job with one tap; the application reaches the employer
//   as PESO-Referred because PESO already verified the NSRP profile.
// - Any change to a verified NSRP profile sends it back to PESO (submitted) for re-checking.
// ============================================================
const crypto = require('crypto');
const { notify } = require('./referral');
const { DERIVED_COLUMNS, normalizeNsrpProfile, toBlockLetters } = require('./nsrpForm');
const { attachNsrp } = require('./nsrpStore');

const NSRP_STATUS_LABELS = {
  not_submitted: 'Not Submitted',
  submitted: 'Submitted',
  for_review: 'For Review',
  verified: 'PESO-Verified',
  needs_revision: 'Needs Revision',
};

// Waiting on PESO.
const NSRP_OPEN_STATUSES = ['submitted', 'for_review'];

// Temporary minimum skill-match rule until PESO Misamis Oriental confirms its own rule.
// Capped at the job's own required-skill count, so a job listing 2 skills needs 2 matches
// and a job with no required skills needs none. Set MIN_SKILL_MATCHES=0 to turn it off.
function minSkillMatches() {
  const value = Number.parseInt(process.env.MIN_SKILL_MATCHES ?? '3', 10);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function requiredMatchesFor(totalRequiredSkills) {
  return Math.min(minSkillMatches(), totalRequiredSkills);
}

const NSRP_COLUMNS = [
  'first_name', 'middle_name', 'last_name', 'date_of_birth', 'gender', 'civil_status',
  'contact_number', 'address', 'city', 'province', 'education_level', 'course',
  'years_of_experience', 'employment_status', 'preferred_occupation',
];

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

function parseJson(value) {
  if (!value) return {};
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
}

// Blank values don't count as changes (the profile form sends empty strings for untouched fields).
function withoutBlanks(value) {
  if (Array.isArray(value)) {
    const items = value.map(withoutBlanks).filter((item) => item !== undefined);
    return items.length ? items : undefined;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value)
      .map(([key, item]) => [key, withoutBlanks(item)])
      .filter(([, item]) => item !== undefined);
    return entries.length ? Object.fromEntries(entries) : undefined;
  }
  if (value === null || value === undefined || value === false) return undefined;
  const text = String(value).trim();
  return text === '' ? undefined : text;
}

// Fingerprint of everything PESO verifies: NSRP fields, extended NSRP data, and skills.
// Version 3 (current) is version 2 computed on the block-letter form of the data (only the fields that are
// saved in capitals, see toBlockLetters; summaries rebuilt from the form rows), so a profile that differs
// only by letter case in those fields has the same fingerprint. Version 2 leaves out columns the app
// derives from other fields. Version 1 is the original formula. Older versions are still accepted so
// profiles verified before a change are not sent back (see syncNsrpStatusAfterEdit).
async function nsrpFingerprint(queryable, jobSeekerId, version = 3) {
  const [rows] = await queryable.query('SELECT * FROM job_seekers WHERE id = ?', [jobSeekerId]);
  if (rows.length === 0) return null;
  await attachNsrp(queryable, rows);
  const [skills] = await queryable.query(
    'SELECT skill_id, proficiency_level FROM job_seeker_skills WHERE job_seeker_id = ? ORDER BY skill_id',
    [jobSeekerId]
  );
  return fingerprintOf(rows[0], skills, version);
}

// The fingerprint of one profile row (with nsrp_full_data) and its skills rows; no database access.
// (Also used by migrate-normalize.js to prove the fingerprints are the same before and after the move.)
function fingerprintOf(row, skills, version = 3) {
  let profile = row;
  if (version === 3) {
    profile = normalizeNsrpProfile(toBlockLetters({ ...profile, nsrp_full_data: parseJson(profile.nsrp_full_data) || {} }));
  }
  const data = withoutBlanks({
    fields: Object.fromEntries(NSRP_COLUMNS
      .filter((column) => version === 1 || !DERIVED_COLUMNS.includes(column))
      .map((column) => [column, profile[column]])),
    full: version === 3 ? profile.nsrp_full_data : parseJson(profile.nsrp_full_data),
    skills: skills.map((skill) => `${skill.skill_id}:${skill.proficiency_level}`),
  }) || {};
  return crypto.createHash('sha256').update(stableStringify(data)).digest('hex');
}

// Fingerprints of the saved profile in every version, taken just before a save changes it (under the row lock).
async function fingerprintsBeforeEdit(queryable, jobSeekerId) {
  return {
    v1: await nsrpFingerprint(queryable, jobSeekerId, 1),
    v2: await nsrpFingerprint(queryable, jobSeekerId, 2),
    v3: await nsrpFingerprint(queryable, jobSeekerId, 3),
  };
}

// Review token: what PESO Admin had on screen when deciding. Covers everything nsrpFingerprint covers
// (NSRP fields, extended data, skills) plus every uploaded form's id and OCR-confirmed flag, so a new upload
// or a newly confirmed scan also counts as a change. Computed on request; nothing is stored.
async function reviewToken(queryable, jobSeekerId) {
  const fingerprint = await nsrpFingerprint(queryable, jobSeekerId);
  if (fingerprint === null) return null;
  const [uploads] = await queryable.query(
    'SELECT id, ocr_confirmed FROM uploaded_nsrp_forms WHERE job_seeker_id = ? ORDER BY id',
    [jobSeekerId]
  );
  const data = { fingerprint, uploads: uploads.map((u) => `${u.id}:${u.ocr_confirmed ? 1 : 0}`) };
  return crypto.createHash('sha256').update(stableStringify(data)).digest('hex');
}

// Every job seeker NSRP write (profile, skills, uploads, OCR confirm) takes this row lock first, and so does
// PESO's Verify/Return, so a decision never mixes data from before and after a seeker's save.
async function lockJobSeeker(conn, jobSeekerId) {
  await conn.query('SELECT id FROM job_seekers WHERE id = ? FOR UPDATE', [jobSeekerId]);
}

// Called after every NSRP save (profile form, OCR confirm, skills).
// - Verified profile changed -> back to PESO for re-checking (or not submitted if now incomplete).
// - Waiting profile became incomplete -> not submitted.
// Returns the new status when it changed, otherwise null.
async function syncNsrpStatusAfterEdit(queryable, jobSeekerId, requirements, before = null) {
  const [rows] = await queryable.query(
    'SELECT id, user_id, first_name, last_name, nsrp_status, nsrp_reviewed_hash FROM job_seekers WHERE id = ?',
    [jobSeekerId]
  );
  if (rows.length === 0) return null;
  const seeker = rows[0];
  const isComplete = Boolean(requirements?.isComplete);

  if (seeker.nsrp_status === 'verified') {
    const stored = seeker.nsrp_reviewed_hash;
    const current = await nsrpFingerprint(queryable, jobSeekerId);
    if (current === stored) return null;
    // Verified under an older fingerprint and unchanged: upgrade the stored fingerprint.
    //  - Nothing changed at all: an older formula still matches the saved data.
    //  - First save in block letters: the data before this save matched the stored (older) fingerprint,
    //    and the only difference now is letter case in the capitalized fields (same version-3 fingerprint).
    const unchanged = [await nsrpFingerprint(queryable, jobSeekerId, 2), await nsrpFingerprint(queryable, jobSeekerId, 1)].includes(stored);
    const caseOnly = Boolean(before) && [before.v1, before.v2].includes(stored) && before.v3 === current;
    if (unchanged || caseOnly) {
      await queryable.query('UPDATE job_seekers SET nsrp_reviewed_hash = ? WHERE id = ?', [current, jobSeekerId]);
      return null;
    }
    const next = isComplete ? 'submitted' : 'not_submitted';
    await queryable.query(
      `UPDATE job_seekers
       SET nsrp_status = ?, nsrp_review_notes = NULL, nsrp_submitted_at = ${next === 'submitted' ? 'NOW()' : 'NULL'}
       WHERE id = ?`,
      [next, jobSeekerId]
    );
    await notify(
      queryable,
      seeker.user_id,
      'NSRP Profile Sent Back to PESO',
      next === 'submitted'
        ? 'You changed your PESO-verified NSRP profile, so it was sent to PESO for re-checking. You can apply with PESO referral again once PESO verifies it.'
        : 'You changed your PESO-verified NSRP profile and some required items are now missing. Complete them and submit your NSRP profile to PESO again.',
      'nsrp_review',
      jobSeekerId,
      'job_seeker'
    );
    if (next === 'submitted') {
      await notifyAdminsOfSubmission(queryable, seeker, 'NSRP Profile Updated', 'updated their verified NSRP profile. Please re-check it.');
    }
    return next;
  }

  if (NSRP_OPEN_STATUSES.includes(seeker.nsrp_status) && !isComplete) {
    await queryable.query(
      "UPDATE job_seekers SET nsrp_status = 'not_submitted', nsrp_submitted_at = NULL WHERE id = ?",
      [jobSeekerId]
    );
    return 'not_submitted';
  }
  return null;
}

async function notifyAdminsOfSubmission(queryable, seeker, title, action) {
  await queryable.query(
    `INSERT INTO notifications (user_id, title, message, type, related_id, related_type)
     SELECT id, ?, ?, 'nsrp_review', ?, 'job_seeker'
     FROM users WHERE role = 'admin' AND account_status = 'active'`,
    [title, `${seeker.first_name || ''} ${seeker.last_name || ''}`.trim() + ` ${action}`, seeker.id]
  );
}

module.exports = {
  NSRP_STATUS_LABELS,
  NSRP_OPEN_STATUSES,
  minSkillMatches,
  requiredMatchesFor,
  nsrpFingerprint,
  fingerprintOf,
  fingerprintsBeforeEdit,
  reviewToken,
  lockJobSeeker,
  syncNsrpStatusAfterEdit,
  notifyAdminsOfSubmission,
};
