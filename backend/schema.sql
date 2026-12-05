-- ============================================================
-- PESO-Link MisOr - MySQL Schema
-- IT323 Applications Development and Emerging Technology
-- ============================================================

CREATE DATABASE IF NOT EXISTS peso_link_misor
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

USE peso_link_misor;

-- Drop tables (idempotent for re-running seed)
SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS peso_assessment_programs;
DROP TABLE IF EXISTS peso_assessments;
DROP TABLE IF EXISTS job_seeker_section8_skills;
DROP TABLE IF EXISTS job_seeker_work_experience;
DROP TABLE IF EXISTS job_seeker_licenses;
DROP TABLE IF EXISTS job_seeker_eligibilities;
DROP TABLE IF EXISTS job_seeker_trainings;
DROP TABLE IF EXISTS job_seeker_education;
DROP TABLE IF EXISTS job_seeker_languages;
DROP TABLE IF EXISTS job_seeker_disabilities;
DROP TABLE IF EXISTS job_seeker_preferred_locations;
DROP TABLE IF EXISTS job_seeker_preferred_occupations;
DROP TABLE IF EXISTS job_seeker_nsrp_details;
DROP TABLE IF EXISTS application_status_history;
DROP TABLE IF EXISTS job_applications;
DROP TABLE IF EXISTS job_required_skills;
DROP TABLE IF EXISTS job_posts;
DROP TABLE IF EXISTS job_seeker_skills;
DROP TABLE IF EXISTS skills;
DROP TABLE IF EXISTS skill_categories;
DROP TABLE IF EXISTS uploaded_nsrp_forms;
DROP TABLE IF EXISTS notifications;
DROP TABLE IF EXISTS peso_admins;
DROP TABLE IF EXISTS employers;
DROP TABLE IF EXISTS job_seekers;
DROP TABLE IF EXISTS users;
SET FOREIGN_KEY_CHECKS = 1;

-- 1. users (authentication base table)
CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('job_seeker', 'employer', 'admin') NOT NULL,
  account_status ENUM('active', 'pending', 'suspended') DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- Note: the column is named `account_status` (renamed for consistency).

-- 2. job_seekers (NSRP profile fields)
CREATE TABLE job_seekers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  first_name VARCHAR(100),
  middle_name VARCHAR(100),
  last_name VARCHAR(100),
  date_of_birth DATE,
  gender ENUM('male', 'female', 'other'),
  civil_status ENUM('single', 'married', 'widowed', 'separated', 'live-in'),
  contact_number VARCHAR(20),
  address TEXT,
  city VARCHAR(100),
  province VARCHAR(100),
  education_level VARCHAR(100),
  course VARCHAR(100),
  years_of_experience INT DEFAULT 0,
  employment_status ENUM('unemployed', 'underemployed', 'employed'),
  preferred_occupation VARCHAR(255),
  -- TRUE when all required NSRP fields are filled; the gate for submitting the NSRP to PESO.
  profile_completed BOOLEAN DEFAULT FALSE,
  -- One-time PESO verification of the NSRP profile; verified seekers apply to any job as PESO-Referred.
  nsrp_status ENUM('not_submitted', 'submitted', 'for_review', 'verified', 'needs_revision') NOT NULL DEFAULT 'not_submitted',
  nsrp_review_notes TEXT NULL,
  nsrp_reviewed_by INT NULL,
  nsrp_reviewed_at TIMESTAMP NULL,
  nsrp_submitted_at TIMESTAMP NULL,
  -- When the job seeker accepted the NSRP form's certification/authorization statement.
  nsrp_certified_at TIMESTAMP NULL,
  -- Fingerprint of the NSRP data PESO verified; any change sends the profile back for re-checking.
  nsrp_reviewed_hash CHAR(64) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  -- One profile per login; the reviewer is a real user (normalization, phase 1).
  UNIQUE KEY uq_job_seekers_user (user_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_job_seekers_reviewed_by FOREIGN KEY (nsrp_reviewed_by) REFERENCES users(id) ON DELETE SET NULL
);

-- 3. employers (with PESO Admin approval)
CREATE TABLE employers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  company_name VARCHAR(255) NOT NULL,
  company_address TEXT,
  contact_person VARCHAR(100),
  contact_number VARCHAR(20),
  business_type VARCHAR(100),
  company_size ENUM('small', 'medium', 'large'),
  approval_status ENUM('pending', 'approved', 'rejected') DEFAULT 'pending',
  approved_by INT,
  approved_at TIMESTAMP NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_employers_user (user_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
);

-- 4. peso_admins
CREATE TABLE peso_admins (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  full_name VARCHAR(255) NOT NULL,
  position VARCHAR(100),
  contact_number VARCHAR(20),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_peso_admins_user (user_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 5. skill_categories + skills (master list). Each field of skills is a row of its own (3NF).
CREATE TABLE skill_categories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(50) NOT NULL UNIQUE,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE skills (
  id INT AUTO_INCREMENT PRIMARY KEY,
  skill_name VARCHAR(100) UNIQUE NOT NULL,
  category_id INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_skills_category FOREIGN KEY (category_id) REFERENCES skill_categories(id) ON DELETE SET NULL
);

-- 6. job_seeker_skills
CREATE TABLE job_seeker_skills (
  id INT AUTO_INCREMENT PRIMARY KEY,
  job_seeker_id INT NOT NULL,
  skill_id INT NOT NULL,
  proficiency_level ENUM('beginner', 'intermediate', 'advanced', 'expert') DEFAULT 'beginner',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (job_seeker_id) REFERENCES job_seekers(id) ON DELETE CASCADE,
  FOREIGN KEY (skill_id) REFERENCES skills(id) ON DELETE CASCADE,
  UNIQUE KEY unique_seeker_skill (job_seeker_id, skill_id)
);

-- 7. job_posts
CREATE TABLE job_posts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  employer_id INT NOT NULL,
  job_title VARCHAR(255) NOT NULL,
  job_description TEXT NOT NULL,
  job_type ENUM('full-time', 'part-time', 'contract', 'temporary') DEFAULT 'full-time',
  salary_min DECIMAL(10, 2),
  salary_max DECIMAL(10, 2),
  location VARCHAR(255),
  vacancies INT DEFAULT 1,
  requirements TEXT,
  application_email VARCHAR(255),  -- optional external application path (not tracked by PESO-Link)
  status ENUM('active', 'closed', 'draft') DEFAULT 'active',
  posted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  closing_date DATE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (employer_id) REFERENCES employers(id) ON DELETE CASCADE
);

-- 8. job_required_skills
CREATE TABLE job_required_skills (
  id INT AUTO_INCREMENT PRIMARY KEY,
  job_post_id INT NOT NULL,
  skill_id INT NOT NULL,
  required_level ENUM('beginner', 'intermediate', 'advanced', 'expert') DEFAULT 'beginner',
  is_required BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (job_post_id) REFERENCES job_posts(id) ON DELETE CASCADE,
  FOREIGN KEY (skill_id) REFERENCES skills(id) ON DELETE CASCADE,
  UNIQUE KEY unique_job_skill (job_post_id, skill_id)
);

-- 9. job_applications (PESO-Link referral records: one per job seeker per job post)
--    referral_status    - peso_referred when a PESO-verified job seeker applies (see job_seekers.nsrp_status);
--                         closed when withdrawn. submitted/for_review/rejected remain for older per-job records.
--    application_status - set by the employer for PESO-referred applicants: for_review -> for_interview -> hired | rejected
CREATE TABLE job_applications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  job_post_id INT NOT NULL,
  job_seeker_id INT NOT NULL,
  application_status ENUM('submitted', 'pending', 'for_review', 'for_interview', 'hired', 'rejected', 'closed') DEFAULT 'submitted',
  referral_status ENUM('submitted', 'for_review', 'peso_referred', 'rejected', 'closed') NOT NULL DEFAULT 'submitted',
  referral_notes TEXT,
  referral_reviewed_by INT NULL,
  referral_reviewed_at TIMESTAMP NULL,
  cover_letter TEXT,
  applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (job_post_id) REFERENCES job_posts(id) ON DELETE CASCADE,
  FOREIGN KEY (job_seeker_id) REFERENCES job_seekers(id) ON DELETE CASCADE,
  CONSTRAINT fk_applications_reviewed_by FOREIGN KEY (referral_reviewed_by) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE KEY unique_application (job_post_id, job_seeker_id)
);

-- 10. application_status_history
CREATE TABLE application_status_history (
  id INT AUTO_INCREMENT PRIMARY KEY,
  application_id INT NOT NULL,
  status_type ENUM('referral', 'application') NOT NULL DEFAULT 'application',
  old_status VARCHAR(50),
  new_status VARCHAR(50) NOT NULL,
  changed_by INT,
  notes TEXT,
  changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (application_id) REFERENCES job_applications(id) ON DELETE CASCADE,
  FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
);

-- 11. notifications
CREATE TABLE notifications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  title VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  type VARCHAR(50),
  is_read BOOLEAN DEFAULT FALSE,
  related_id INT,
  related_type VARCHAR(50),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 12. uploaded_nsrp_forms
CREATE TABLE uploaded_nsrp_forms (
  id INT AUTO_INCREMENT PRIMARY KEY,
  job_seeker_id INT NOT NULL,
  image_base64 LONGTEXT NOT NULL,
  ocr_extracted_data JSON,
  ocr_confirmed BOOLEAN DEFAULT FALSE,
  uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (job_seeker_id) REFERENCES job_seekers(id) ON DELETE CASCADE
);

-- 13. NSRP Form 1 answers (normalization, phase 2): single answers in one row per job seeker, each repeating
--     group of the form in its own table, and PESO's "For use of PESO only" assessment. Same tables as
--     services/nsrpTables.js (used by migrate-normalize.js for existing databases).
CREATE TABLE job_seeker_nsrp_details (
  job_seeker_id INT NOT NULL PRIMARY KEY,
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
  CONSTRAINT fk_nsrp_details_seeker FOREIGN KEY (job_seeker_id) REFERENCES job_seekers(id) ON DELETE CASCADE
);

CREATE TABLE job_seeker_preferred_occupations (
  job_seeker_id INT NOT NULL, position INT NOT NULL, occupation TEXT NULL,
  PRIMARY KEY (job_seeker_id, position),
  CONSTRAINT fk_pref_occupations_seeker FOREIGN KEY (job_seeker_id) REFERENCES job_seekers(id) ON DELETE CASCADE
);

CREATE TABLE job_seeker_preferred_locations (
  job_seeker_id INT NOT NULL, location_type ENUM('local', 'overseas') NOT NULL, position INT NOT NULL, location TEXT NULL,
  PRIMARY KEY (job_seeker_id, location_type, position),
  CONSTRAINT fk_pref_locations_seeker FOREIGN KEY (job_seeker_id) REFERENCES job_seekers(id) ON DELETE CASCADE
);

CREATE TABLE job_seeker_disabilities (
  job_seeker_id INT NOT NULL, position INT NOT NULL, disability TEXT NULL,
  PRIMARY KEY (job_seeker_id, position),
  CONSTRAINT fk_disabilities_seeker FOREIGN KEY (job_seeker_id) REFERENCES job_seekers(id) ON DELETE CASCADE
);

CREATE TABLE job_seeker_languages (
  job_seeker_id INT NOT NULL, language ENUM('english', 'filipino', 'other') NOT NULL, name TEXT NULL,
  can_read TINYINT(1) NULL, can_write TINYINT(1) NULL, can_speak TINYINT(1) NULL, can_understand TINYINT(1) NULL,
  PRIMARY KEY (job_seeker_id, language),
  CONSTRAINT fk_languages_seeker FOREIGN KEY (job_seeker_id) REFERENCES job_seekers(id) ON DELETE CASCADE
);

CREATE TABLE job_seeker_education (
  job_seeker_id INT NOT NULL, level ENUM('elementary', 'secondary', 'tertiary', 'graduate') NOT NULL,
  school TEXT NULL, course TEXT NULL, year_graduated TEXT NULL, level_reached TEXT NULL,
  year_last_attended TEXT NULL, awards TEXT NULL,
  PRIMARY KEY (job_seeker_id, level),
  CONSTRAINT fk_education_seeker FOREIGN KEY (job_seeker_id) REFERENCES job_seekers(id) ON DELETE CASCADE
);

CREATE TABLE job_seeker_trainings (
  job_seeker_id INT NOT NULL, row_no INT NOT NULL,
  course TEXT NULL, duration TEXT NULL, institution TEXT NULL, certificate TEXT NULL,
  PRIMARY KEY (job_seeker_id, row_no),
  CONSTRAINT fk_trainings_seeker FOREIGN KEY (job_seeker_id) REFERENCES job_seekers(id) ON DELETE CASCADE
);

CREATE TABLE job_seeker_eligibilities (
  job_seeker_id INT NOT NULL, row_no INT NOT NULL,
  eligibility TEXT NULL, rating TEXT NULL, exam_date TEXT NULL,
  PRIMARY KEY (job_seeker_id, row_no),
  CONSTRAINT fk_eligibilities_seeker FOREIGN KEY (job_seeker_id) REFERENCES job_seekers(id) ON DELETE CASCADE
);

CREATE TABLE job_seeker_licenses (
  job_seeker_id INT NOT NULL, row_no INT NOT NULL,
  license TEXT NULL, valid_until TEXT NULL,
  PRIMARY KEY (job_seeker_id, row_no),
  CONSTRAINT fk_licenses_seeker FOREIGN KEY (job_seeker_id) REFERENCES job_seekers(id) ON DELETE CASCADE
);

CREATE TABLE job_seeker_work_experience (
  job_seeker_id INT NOT NULL, row_no INT NOT NULL,
  company TEXT NULL, address TEXT NULL, position TEXT NULL, dates TEXT NULL, status TEXT NULL,
  PRIMARY KEY (job_seeker_id, row_no),
  CONSTRAINT fk_work_experience_seeker FOREIGN KEY (job_seeker_id) REFERENCES job_seekers(id) ON DELETE CASCADE
);

CREATE TABLE job_seeker_section8_skills (
  job_seeker_id INT NOT NULL, position INT NOT NULL, skill_name TEXT NULL,
  PRIMARY KEY (job_seeker_id, position),
  CONSTRAINT fk_section8_skills_seeker FOREIGN KEY (job_seeker_id) REFERENCES job_seekers(id) ON DELETE CASCADE
);

CREATE TABLE peso_assessments (
  job_seeker_id INT NOT NULL PRIMARY KEY,
  other TEXT NULL,
  assessed_by INT NULL,
  assessed_at DATETIME(3) NULL,
  CONSTRAINT fk_peso_assessments_seeker FOREIGN KEY (job_seeker_id) REFERENCES job_seekers(id) ON DELETE CASCADE,
  CONSTRAINT fk_peso_assessments_admin FOREIGN KEY (assessed_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE peso_assessment_programs (
  job_seeker_id INT NOT NULL, position INT NOT NULL, program VARCHAR(50) NOT NULL,
  PRIMARY KEY (job_seeker_id, position),
  CONSTRAINT fk_assessment_programs FOREIGN KEY (job_seeker_id) REFERENCES peso_assessments(job_seeker_id) ON DELETE CASCADE
);

-- Indexes for performance
CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_role ON users(role);
CREATE INDEX idx_jobs_status ON job_posts(status);
CREATE INDEX idx_applications_status ON job_applications(application_status);
CREATE INDEX idx_notifications_user ON notifications(user_id, is_read);
-- Searches and reports (normalization, phase 1)
CREATE INDEX idx_job_seekers_nsrp_status ON job_seekers(nsrp_status);
CREATE INDEX idx_job_seekers_city ON job_seekers(city);
CREATE INDEX idx_job_posts_location ON job_posts(location);
CREATE INDEX idx_job_posts_posted_at ON job_posts(posted_at);
CREATE INDEX idx_users_created_at ON users(created_at);
CREATE INDEX idx_history_changed_at ON application_status_history(changed_at);
CREATE INDEX idx_uploads_uploaded_at ON uploaded_nsrp_forms(uploaded_at);
