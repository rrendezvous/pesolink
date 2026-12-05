'use strict';

// Tables for the NSRP Form 1 answers (database normalization, phase 2). Used by migrate-normalize.js for
// existing databases; schema.sql has the same tables for new ones (tests/e2e_normalize.mjs checks they match).
// Text answers are TEXT, as in the form there is no length limit on them (the old JSON column had none either).
// `tableOptions` is the character set and collation of the existing tables (e.g. 'DEFAULT CHARSET=utf8mb4 COLLATE=...').
const SEEKER = 'job_seeker_id INT NOT NULL';
const SEEKER_FK = (name) => `CONSTRAINT fk_${name}_seeker FOREIGN KEY (job_seeker_id) REFERENCES job_seekers(id) ON DELETE CASCADE`;

function nsrpTableStatements(tableOptions = '') {
  return [
    // I-II. Single answers: one row per job seeker. The summary columns (last group) hold a text only when it
    // is not what the form rows give (older free-text answers); NULL = built from the rows.
    `CREATE TABLE IF NOT EXISTS job_seeker_nsrp_details (
  ${SEEKER} PRIMARY KEY,
  suffix TEXT NULL, place_of_birth TEXT NULL, religion TEXT NULL, height TEXT NULL, weight TEXT NULL,
  tin TEXT NULL, gsis_sss_no TEXT NULL, pagibig_no TEXT NULL, philhealth_no TEXT NULL,
  email_address TEXT NULL, landline_number TEXT NULL, cell_phone_number TEXT NULL,
  house_street TEXT NULL, village TEXT NULL, barangay TEXT NULL,
  disability TEXT NULL, disability_other TEXT NULL,
  employment_type TEXT NULL, employment_type_other TEXT NULL, terminated_abroad_country TEXT NULL,
  looking_for_work TEXT NULL, looking_duration TEXT NULL, willing_to_work_immediately TEXT NULL,
  available_when TEXT NULL, availability TEXT NULL, four_ps_beneficiary TEXT NULL, household_id TEXT NULL,
  preferred_work_location TEXT NULL, expected_salary TEXT NULL, passport_number TEXT NULL, passport_expiry TEXT NULL,
  other_skills TEXT NULL, other_skills_acquired TEXT NULL, other_skills_other TEXT NULL,
  language_dialect TEXT NULL, language_proficiency TEXT NULL,
  elementary_background TEXT NULL, secondary_background TEXT NULL, tertiary_background TEXT NULL,
  graduate_studies_background TEXT NULL, trainings TEXT NULL, eligibility_license TEXT NULL, work_experience TEXT NULL,
  preferred_occupations TEXT NULL, preferred_local_locations TEXT NULL, preferred_overseas_locations TEXT NULL,
  -- 1 = the Disability / Section VIII tick boxes were answered (even with no box ticked);
  -- NULL = only an older free-text answer (the app then reads the ticks from that text).
  disabilities_answered TINYINT(1) NULL, section8_answered TINYINT(1) NULL,
  ${SEEKER_FK('nsrp_details')}
) ${tableOptions}`,
    // II. Preferred occupations and work locations (in the order written on the form)
    `CREATE TABLE IF NOT EXISTS job_seeker_preferred_occupations (
  ${SEEKER}, position INT NOT NULL, occupation TEXT NULL,
  PRIMARY KEY (job_seeker_id, position),
  ${SEEKER_FK('pref_occupations')}
) ${tableOptions}`,
    `CREATE TABLE IF NOT EXISTS job_seeker_preferred_locations (
  ${SEEKER}, location_type ENUM('local', 'overseas') NOT NULL, position INT NOT NULL, location TEXT NULL,
  PRIMARY KEY (job_seeker_id, location_type, position),
  ${SEEKER_FK('pref_locations')}
) ${tableOptions}`,
    // I. Disability (ticked boxes)
    `CREATE TABLE IF NOT EXISTS job_seeker_disabilities (
  ${SEEKER}, position INT NOT NULL, disability TEXT NULL,
  PRIMARY KEY (job_seeker_id, position),
  ${SEEKER_FK('disabilities')}
) ${tableOptions}`,
    // III. Language / dialect proficiency (English, Filipino, one other)
    `CREATE TABLE IF NOT EXISTS job_seeker_languages (
  ${SEEKER}, language ENUM('english', 'filipino', 'other') NOT NULL, name TEXT NULL,
  can_read TINYINT(1) NULL, can_write TINYINT(1) NULL, can_speak TINYINT(1) NULL, can_understand TINYINT(1) NULL,
  PRIMARY KEY (job_seeker_id, language),
  ${SEEKER_FK('languages')}
) ${tableOptions}`,
    // IV. Educational background (one row per level)
    `CREATE TABLE IF NOT EXISTS job_seeker_education (
  ${SEEKER}, level ENUM('elementary', 'secondary', 'tertiary', 'graduate') NOT NULL,
  school TEXT NULL, course TEXT NULL, year_graduated TEXT NULL, level_reached TEXT NULL,
  year_last_attended TEXT NULL, awards TEXT NULL,
  PRIMARY KEY (job_seeker_id, level),
  ${SEEKER_FK('education')}
) ${tableOptions}`,
    // V. Technical / vocational training
    `CREATE TABLE IF NOT EXISTS job_seeker_trainings (
  ${SEEKER}, row_no INT NOT NULL,
  course TEXT NULL, duration TEXT NULL, institution TEXT NULL, certificate TEXT NULL,
  PRIMARY KEY (job_seeker_id, row_no),
  ${SEEKER_FK('trainings')}
) ${tableOptions}`,
    // VI. Eligibility (civil service) and professional license
    `CREATE TABLE IF NOT EXISTS job_seeker_eligibilities (
  ${SEEKER}, row_no INT NOT NULL,
  eligibility TEXT NULL, rating TEXT NULL, exam_date TEXT NULL,
  PRIMARY KEY (job_seeker_id, row_no),
  ${SEEKER_FK('eligibilities')}
) ${tableOptions}`,
    `CREATE TABLE IF NOT EXISTS job_seeker_licenses (
  ${SEEKER}, row_no INT NOT NULL,
  license TEXT NULL, valid_until TEXT NULL,
  PRIMARY KEY (job_seeker_id, row_no),
  ${SEEKER_FK('licenses')}
) ${tableOptions}`,
    // VII. Work experience
    `CREATE TABLE IF NOT EXISTS job_seeker_work_experience (
  ${SEEKER}, row_no INT NOT NULL,
  company TEXT NULL, address TEXT NULL, position TEXT NULL, dates TEXT NULL, status TEXT NULL,
  PRIMARY KEY (job_seeker_id, row_no),
  ${SEEKER_FK('work_experience')}
) ${tableOptions}`,
    // VIII. Other skills acquired without certificate (ticked boxes; "Others" text is in the details row)
    `CREATE TABLE IF NOT EXISTS job_seeker_section8_skills (
  ${SEEKER}, position INT NOT NULL, skill_name TEXT NULL,
  PRIMARY KEY (job_seeker_id, position),
  ${SEEKER_FK('section8_skills')}
) ${tableOptions}`,
    // "For use of PESO only": the assessing admin is a link to the account; assessed_at is UTC.
    `CREATE TABLE IF NOT EXISTS peso_assessments (
  ${SEEKER} PRIMARY KEY,
  other TEXT NULL,
  assessed_by INT NULL,
  assessed_at DATETIME(3) NULL,
  ${SEEKER_FK('peso_assessments')},
  CONSTRAINT fk_peso_assessments_admin FOREIGN KEY (assessed_by) REFERENCES users(id) ON DELETE SET NULL
) ${tableOptions}`,
    `CREATE TABLE IF NOT EXISTS peso_assessment_programs (
  ${SEEKER}, position INT NOT NULL, program VARCHAR(50) NOT NULL,
  PRIMARY KEY (job_seeker_id, position),
  CONSTRAINT fk_assessment_programs FOREIGN KEY (job_seeker_id) REFERENCES peso_assessments(job_seeker_id) ON DELETE CASCADE
) ${tableOptions}`,
  ];
}

module.exports = { nsrpTableStatements };
