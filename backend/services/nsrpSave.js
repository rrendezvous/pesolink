// ============================================================
// Saving an NSRP profile and its skills: one code path for the job seeker (routes/jobSeeker.js) and for
// PESO Admin encoding a walk-in job seeker's form (routes/adminEncode.js), so the rules cannot drift apart.
// The caller holds a connection and has begun a transaction; these functions lock the job seeker row first.
// ============================================================
const { normalizeNsrpProfile, toBlockLetters, dateOfBirthError } = require('./nsrpForm');
const { lockJobSeeker, fingerprintsBeforeEdit } = require('./nsrpReview');
const { refreshProfileCompleted } = require('./nsrpProfileValidation');
const { saveNsrpFull } = require('./nsrpStore');

/** Profile form body -> the saved fields (block letters, summaries filled) and a date-of-birth problem, if any. */
function readProfileBody(body) {
  const fields = normalizeNsrpProfile(toBlockLetters(body));
  return { fields, error: dateOfBirthError(fields.date_of_birth) };
}

/**
 * Saves the profile fields. A change to a PESO-verified profile sends it back to PESO for re-checking (as before).
 * Returns the referral requirements (incl. nsrp_status_changed_to).
 */
async function saveProfileFields(conn, jobSeekerId, f) {
  await lockJobSeeker(conn, jobSeekerId);
  const before = await fingerprintsBeforeEdit(conn, jobSeekerId);
  await conn.query(
    `UPDATE job_seekers SET
       first_name=?, middle_name=?, last_name=?, date_of_birth=?, gender=?,
       civil_status=?, contact_number=?, address=?, city=?, province=?,
       education_level=?, course=?, years_of_experience=?, employment_status=?,
       preferred_occupation=?
     WHERE id=?`,
    [
      f.first_name || null,
      f.middle_name || null,
      f.last_name || null,
      f.date_of_birth || null,
      f.gender || null,
      f.civil_status || null,
      f.contact_number || null,
      f.address || null,
      f.city || null,
      f.province || null,
      f.education_level || null,
      f.course || null,
      f.years_of_experience || 0,
      f.employment_status || null,
      f.preferred_occupation || null,
      jobSeekerId,
    ]
  );
  // The NSRP Form 1 answers are saved in their own tables (services/nsrpStore.js).
  await saveNsrpFull(conn, jobSeekerId, f.nsrp_full_data || null);
  // "Profile complete" means all required NSRP fields are filled - the gate for submitting the NSRP to PESO.
  return refreshProfileCompleted(conn, jobSeekerId, before);
}

/** Replaces the selected skills ([{ skill_id, proficiency_level }]). Returns the referral requirements. */
async function replaceSkills(conn, jobSeekerId, skills) {
  await lockJobSeeker(conn, jobSeekerId);
  await conn.query('DELETE FROM job_seeker_skills WHERE job_seeker_id = ?', [jobSeekerId]);
  for (const s of skills) {
    if (!s.skill_id) continue;
    await conn.query(
      `INSERT INTO job_seeker_skills (job_seeker_id, skill_id, proficiency_level)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE proficiency_level = VALUES(proficiency_level)`,
      [jobSeekerId, s.skill_id, s.proficiency_level || 'beginner']
    );
  }
  // Skills are one of the NSRP review requirements, so completeness can change here too.
  return refreshProfileCompleted(conn, jobSeekerId);
}

/** The saved skills of a job seeker (same shape as GET /api/job-seeker/profile). */
async function savedSkills(queryable, jobSeekerId) {
  const [rows] = await queryable.query(
    `SELECT s.id, s.skill_name, sc.name AS category, jss.proficiency_level
     FROM job_seeker_skills jss
     JOIN skills s ON s.id = jss.skill_id LEFT JOIN skill_categories sc ON sc.id = s.category_id
     WHERE jss.job_seeker_id = ?`,
    [jobSeekerId]
  );
  return rows;
}

module.exports = { readProfileBody, saveProfileFields, replaceSkills, savedSkills };
