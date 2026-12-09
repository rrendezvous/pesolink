// ============================================================
// PESO Admin: enroll a walk-in job seeker and encode their NSRP form at the office (panel revision, Dec 2026)
//   POST /api/admin/encode/enrol              create the job seeker account (the job seeker types the password)
//   GET  /api/admin/encode/:jobSeekerId       the profile, skills and required items (same shape as the job seeker's)
//   POST /api/admin/encode/:jobSeekerId/profile   save the NSRP form   (same save code as the job seeker's)
//   POST /api/admin/encode/:jobSeekerId/skills    save the skills      (same save code as the job seeker's)
//   POST /api/admin/encode/:jobSeekerId/submit    send it for verification; needs paper_form_signed: true
// PESO may encode only a profile that is Not Submitted or Needs Revision (the states in which a job seeker can
// edit and submit), of an active account. It is then verified in the normal NSRP queue. The job seeker's own
// certification time (nsrp_certified_at) is left empty (cleared if set before): the signed paper NSRP Form 1 kept at
// PESO stands in for it.
// No database change.
// ============================================================
const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { isValidEmail, INVALID_EMAIL_MESSAGE } = require('../services/email');
const { validateReferralReadiness, refreshProfileCompleted } = require('../services/nsrpProfileValidation');
const { NSRP_STATUS_LABELS, lockJobSeeker, notifyAdminsOfSubmission } = require('../services/nsrpReview');
const { dateOfBirthError } = require('../services/nsrpForm');
const { readProfileBody, saveProfileFields, replaceSkills, savedSkills } = require('../services/nsrpSave');
const { attachNsrp, saveNsrpFull } = require('../services/nsrpStore');
const { inputTooLongMessage } = require('../services/inputTooLong');

const router = express.Router();
router.use(authenticate, requireRole('admin'));

const ENCODABLE = ['not_submitted', 'needs_revision'];
const caps = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().toUpperCase();

// POST /api/admin/encode/enrol
router.post('/enrol', async (req, res) => {
  const { email, password, confirm_new_person: confirmNewPerson } = req.body || {};
  const dob = String(req.body?.date_of_birth || '').trim();
  const firstName = caps(req.body?.first_name);
  const middleName = caps(req.body?.middle_name);
  const lastName = caps(req.body?.last_name);
  const suffix = caps(req.body?.suffix);
  if (!firstName || !lastName) return res.status(400).json({ error: 'First name and last name are required.' });
  if (!dob) return res.status(400).json({ error: 'Date of birth is required.' });
  const dobError = dateOfBirthError(dob);
  if (dobError) return res.status(400).json({ error: dobError });
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return res.status(400).json({ error: 'Email is required.' });
  if (!isValidEmail(cleanEmail)) return res.status(400).json({ error: INVALID_EMAIL_MESSAGE });
  if (typeof password !== 'string' || password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  let conn;
  try {
    conn = await db.getConnection();
    await conn.beginTransaction();
    const [taken] = await conn.query('SELECT id FROM users WHERE email = ?', [cleanEmail]);
    if (taken.length) {
      await conn.rollback();
      return res.status(409).json({ error: 'Email already registered', code: 'EMAIL_TAKEN' });
    }
    // Possible duplicate: a job seeker with the same first name, last name and date of birth.
    const [same] = await conn.query(
      `SELECT js.id, js.first_name, js.middle_name, js.last_name, js.date_of_birth, js.nsrp_status, u.email, u.account_status
       FROM job_seekers js JOIN users u ON u.id = js.user_id
       WHERE UPPER(TRIM(js.first_name)) = ? AND UPPER(TRIM(js.last_name)) = ? AND js.date_of_birth = ?`,
      [firstName, lastName, dob]
    );
    if (same.length && confirmNewPerson !== true) {
      await conn.rollback();
      return res.status(409).json({
        error: 'A job seeker with the same name and date of birth already has an account.',
        code: 'POSSIBLE_DUPLICATE',
        matches: same.map((m) => ({
          id: m.id,
          name: [m.first_name, m.middle_name, m.last_name].filter(Boolean).join(' '),
          email: m.email,
          nsrp_status: m.nsrp_status,
          account_status: m.account_status,
        })),
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const [user] = await conn.query(
      "INSERT INTO users (email, password_hash, role, account_status) VALUES (?, ?, 'job_seeker', 'active')",
      [cleanEmail, passwordHash]
    );
    const [seeker] = await conn.query(
      `INSERT INTO job_seekers (user_id, first_name, middle_name, last_name, date_of_birth)
       VALUES (?, ?, ?, ?, ?)`,
      [user.insertId, firstName, middleName || null, lastName, dob]
    );
    if (suffix) await saveNsrpFull(conn, seeker.insertId, { suffix }, { touch: false });
    await conn.query(
      `INSERT INTO notifications (user_id, title, message, type)
       VALUES (?, ?, ?, 'account_created')`,
      [
        user.insertId,
        'Account Created by PESO',
        'PESO Admin created your job seeker account at the PESO office. Sign in with your email and the password you typed.',
      ]
    );
    await conn.commit();
    res.status(201).json({ message: 'Job seeker account created', job_seeker_id: seeker.insertId, user_id: user.insertId });
  } catch (err) {
    if (conn) await conn.rollback();
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Email already registered', code: 'EMAIL_TAKEN' });
    const tooLong = inputTooLongMessage(err);
    if (tooLong) return res.status(400).json({ error: tooLong, code: 'TOO_LONG' });
    console.error('[Admin Enroll Job Seeker]', err);
    res.status(500).json({ error: 'Failed to create the job seeker account' });
  } finally {
    if (conn) conn.release();
  }
});

/**
 * Checks that PESO may encode this job seeker's form. Call inside a transaction: the row is locked first, so
 * a job seeker submitting at the same moment cannot slip past the check. Returns { seeker } or { status, body }.
 */
async function lockForEncoding(conn, jobSeekerId) {
  await lockJobSeeker(conn, jobSeekerId);
  const [rows] = await conn.query(
    `SELECT js.*, u.account_status FROM job_seekers js JOIN users u ON u.id = js.user_id WHERE js.id = ?`,
    [jobSeekerId]
  );
  const seeker = rows[0];
  if (!seeker) return { status: 404, body: { error: 'Job seeker not found' } };
  if (seeker.account_status !== 'active') {
    return { status: 400, body: { error: 'Reactivate the account first.', code: 'ACCOUNT_DEACTIVATED' } };
  }
  if (!ENCODABLE.includes(seeker.nsrp_status)) {
    return {
      status: 409,
      body: {
        error: `PESO can encode only a profile that is Not Submitted or Needs Revision. This profile is ${NSRP_STATUS_LABELS[seeker.nsrp_status]}.`,
        code: 'NOT_ENCODABLE',
        nsrp_status: seeker.nsrp_status,
      },
    };
  }
  return { seeker };
}

const idOf = (req) => {
  const id = Number(req.params.jobSeekerId);
  return Number.isInteger(id) && id > 0 ? id : null;
};

// GET /api/admin/encode/:jobSeekerId
router.get('/:jobSeekerId', async (req, res) => {
  const id = idOf(req);
  if (!id) return res.status(400).json({ error: 'Invalid job seeker' });
  try {
    const [rows] = await db.query(
      'SELECT js.*, u.email, u.account_status FROM job_seekers js JOIN users u ON u.id = js.user_id WHERE js.id = ?',
      [id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Job seeker not found' });
    const profile = rows[0];
    await attachNsrp(db, profile);
    const skills = await savedSkills(db, id);
    res.json({
      profile,
      skills,
      referral_requirements: validateReferralReadiness(profile, { selectedSkillCount: skills.length }),
      can_encode: profile.account_status === 'active' && ENCODABLE.includes(profile.nsrp_status),
    });
  } catch (err) {
    console.error('[Admin Encode GET]', err);
    res.status(500).json({ error: 'Failed to load the profile' });
  }
});

// POST /api/admin/encode/:jobSeekerId/profile
router.post('/:jobSeekerId/profile', async (req, res) => {
  const id = idOf(req);
  if (!id) return res.status(400).json({ error: 'Invalid job seeker' });
  const { fields, error: dobError } = readProfileBody(req.body);
  if (dobError) return res.status(400).json({ error: dobError });
  let conn;
  try {
    conn = await db.getConnection();
    await conn.beginTransaction();
    const check = await lockForEncoding(conn, id);
    if (!check.seeker) { await conn.rollback(); return res.status(check.status).json(check.body); }
    const requirements = await saveProfileFields(conn, id, fields);
    await conn.commit();
    const [updated] = await db.query('SELECT * FROM job_seekers WHERE id = ?', [id]);
    await attachNsrp(db, updated);
    res.json({ message: 'Profile updated', profile: updated[0], referral_requirements: requirements });
  } catch (err) {
    if (conn) await conn.rollback();
    const tooLong = inputTooLongMessage(err);
    if (tooLong) return res.status(400).json({ error: tooLong, code: 'TOO_LONG' });
    console.error('[Admin Encode profile]', err);
    res.status(500).json({ error: 'Failed to save the profile' });
  } finally {
    if (conn) conn.release();
  }
});

// POST /api/admin/encode/:jobSeekerId/skills
router.post('/:jobSeekerId/skills', async (req, res) => {
  const id = idOf(req);
  if (!id) return res.status(400).json({ error: 'Invalid job seeker' });
  const { skills } = req.body || {};
  if (!Array.isArray(skills)) return res.status(400).json({ error: 'skills must be an array' });
  let conn;
  try {
    conn = await db.getConnection();
    await conn.beginTransaction();
    const check = await lockForEncoding(conn, id);
    if (!check.seeker) { await conn.rollback(); return res.status(check.status).json(check.body); }
    await replaceSkills(conn, id, skills);
    await conn.commit();
    res.json({ message: 'Skills updated', skills: await savedSkills(db, id) });
  } catch (err) {
    if (conn) await conn.rollback();
    console.error('[Admin Encode skills]', err);
    res.status(500).json({ error: 'Failed to save the skills' });
  } finally {
    if (conn) conn.release();
  }
});

// POST /api/admin/encode/:jobSeekerId/submit
router.post('/:jobSeekerId/submit', async (req, res) => {
  const id = idOf(req);
  if (!id) return res.status(400).json({ error: 'Invalid job seeker' });
  if (req.body?.paper_form_signed !== true) {
    return res.status(400).json({
      error: 'Confirm that the job seeker signed the paper NSRP Form 1 kept at PESO.',
      code: 'PAPER_FORM_REQUIRED',
    });
  }
  let conn;
  try {
    conn = await db.getConnection();
    await conn.beginTransaction();
    const check = await lockForEncoding(conn, id);
    if (!check.seeker) { await conn.rollback(); return res.status(check.status).json(check.body); }
    const requirements = await refreshProfileCompleted(conn, id);
    if (!requirements.isComplete) {
      await conn.rollback();
      return res.status(400).json({
        error: 'Complete the required NSRP profile fields before submitting to PESO',
        missing_fields: requirements.missing_fields,
      });
    }
    const seeker = check.seeker;
    const resubmit = seeker.nsrp_status === 'needs_revision';
    // These answers were encoded by PESO, not accepted by the job seeker in the app: clear any earlier in-app
    // certification time (e.g. from a profile the job seeker submitted before it was returned for revision).
    await conn.query(
      "UPDATE job_seekers SET nsrp_status = 'submitted', nsrp_submitted_at = NOW(), nsrp_certified_at = NULL, nsrp_review_notes = NULL WHERE id = ?",
      [id]
    );
    // The alert names the PESO Admin who encoded it and confirmed the signed paper form (the only record, no new column).
    await notifyAdminsOfSubmission(
      conn,
      { ...seeker, id },
      resubmit ? 'NSRP Profile Resubmitted by PESO' : 'NSRP Profile Encoded by PESO',
      `- NSRP profile encoded at the PESO office by ${req.user.email} and sent for verification (signed paper NSRP Form 1 on file).`
    );
    await conn.query(
      `INSERT INTO notifications (user_id, title, message, type, related_id, related_type)
       VALUES (?, 'NSRP Profile Sent to PESO', ?, 'nsrp_review', ?, 'job_seeker')`,
      [seeker.user_id, 'PESO encoded your NSRP profile at the office and sent it for verification. You will be notified when it is verified.', id]
    );
    await conn.commit();
    res.json({ message: 'NSRP profile sent for verification', nsrp_status: 'submitted' });
  } catch (err) {
    if (conn) await conn.rollback();
    console.error('[Admin Encode submit]', err);
    res.status(500).json({ error: 'Failed to submit the profile' });
  } finally {
    if (conn) conn.release();
  }
});

module.exports = router;
