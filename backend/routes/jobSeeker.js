// ============================================================
// Job Seeker Profile Routes
// ============================================================
const express = require('express');
const db = require('../db');
const { attachNsrp } = require('../services/nsrpStore');
const { authenticate, requireRole } = require('../middleware/auth');
const { validateReferralReadiness, refreshProfileCompleted } = require('../services/nsrpProfileValidation');
const { NSRP_STATUS_LABELS, notifyAdminsOfSubmission, lockJobSeeker } = require('../services/nsrpReview');
// Profile and skills saving is shared with PESO Admin's encoding of a walk-in job seeker's form.
const { readProfileBody, saveProfileFields, replaceSkills, savedSkills } = require('../services/nsrpSave');
const { inputTooLongMessage } = require('../services/inputTooLong');

const router = express.Router();

router.use(authenticate, requireRole('job_seeker'));

// Helper: get job_seeker_id from user_id
// `queryable`: pass the connection a route already holds, so it never waits for a second pool connection
// (with every connection held by waiting routes, that could hang). Call it before beginTransaction: a read
// inside the transaction would fix its snapshot before the job seeker row lock is taken.
async function getJobSeekerId(userId, queryable = db) {
  const [rows] = await queryable.query('SELECT id FROM job_seekers WHERE user_id = ?', [userId]);
  return rows[0]?.id || null;
}

// GET /api/job-seeker/profile - get full profile with skills
router.get('/profile', async (req, res) => {
  try {
    const [profileRows] = await db.query(
      'SELECT * FROM job_seekers WHERE user_id = ?',
      [req.user.id]
    );
    if (profileRows.length === 0) {
      return res.status(404).json({ error: 'Profile not found' });
    }
    const profile = profileRows[0];
    await attachNsrp(db, profile);

    const [skills] = await db.query(
      `SELECT s.id, s.skill_name, sc.name AS category, jss.proficiency_level
       FROM job_seeker_skills jss
       JOIN skills s ON s.id = jss.skill_id LEFT JOIN skill_categories sc ON sc.id = s.category_id
       WHERE jss.job_seeker_id = ?`,
      [profile.id]
    );
    const referralRequirements = validateReferralReadiness(profile, { selectedSkillCount: skills.length });

    res.json({ profile, skills, referral_requirements: referralRequirements });
  } catch (err) {
    console.error('[Profile GET]', err);
    res.status(500).json({ error: 'Failed to fetch profile' });
  }
});

// POST /api/job-seeker/profile - create/update NSRP profile
router.post('/profile', async (req, res) => {
  // Fill summary fields (address, education level, background text, ...) from the NSRP form rows.
  const { fields, error: dobError } = readProfileBody(req.body);
  if (dobError) return res.status(400).json({ error: dobError });

  const conn = await db.getConnection();
  try {
    const jsId = await getJobSeekerId(req.user.id, conn);
    if (!jsId) return res.status(404).json({ error: 'Profile not found' });

    await conn.beginTransaction();
    // A change to a PESO-verified profile sends it back to PESO for re-checking.
    const referralRequirements = await saveProfileFields(conn, jsId, fields);
    await conn.commit();

    const [updated] = await db.query('SELECT * FROM job_seekers WHERE id = ?', [jsId]);
    await attachNsrp(db, updated);
    res.json({
      message: 'Profile updated',
      profile: updated[0],
      referral_requirements: referralRequirements,
      nsrp_status_changed_to: referralRequirements.nsrp_status_changed_to,
    });
  } catch (err) {
    await conn.rollback();
    const tooLong = inputTooLongMessage(err);
    if (tooLong) return res.status(400).json({ error: tooLong, code: 'TOO_LONG' });
    console.error('[Profile POST]', err);
    res.status(500).json({ error: 'Failed to update profile' });
  } finally {
    conn.release();
  }
});

// POST /api/job-seeker/profile/submit-nsrp - send the completed NSRP profile to PESO for one-time verification
router.post('/profile/submit-nsrp', async (req, res) => {
  try {
    const jsId = await getJobSeekerId(req.user.id);
    if (!jsId) return res.status(404).json({ error: 'Profile not found' });

    // NSRP Form 1 certification/authorization statement.
    if (req.body?.certified !== true) {
      return res.status(400).json({
        error: 'Please confirm the certification that your NSRP information is true before submitting',
        code: 'CERTIFICATION_REQUIRED',
      });
    }

    const requirements = await refreshProfileCompleted(db, jsId);
    if (!requirements.isComplete) {
      return res.status(400).json({
        error: 'Complete the required NSRP profile fields before submitting to PESO',
        missing_fields: requirements.missing_fields,
      });
    }

    const [rows] = await db.query('SELECT * FROM job_seekers WHERE id = ?', [jsId]);
    const seeker = rows[0];
    if (!['not_submitted', 'needs_revision'].includes(seeker.nsrp_status)) {
      return res.status(409).json({
        error: `Your NSRP profile is already ${NSRP_STATUS_LABELS[seeker.nsrp_status]}`,
        nsrp_status: seeker.nsrp_status,
      });
    }

    // Only from Not Submitted / Needs Revision, checked in the same statement: a second submit sent at the same
    // moment changes nothing and gets the "already submitted" answer (no second alert to PESO)
    const [upd] = await db.query(
      "UPDATE job_seekers SET nsrp_status = 'submitted', nsrp_submitted_at = NOW(), nsrp_certified_at = NOW(), nsrp_review_notes = NULL WHERE id = ? AND nsrp_status IN ('not_submitted', 'needs_revision')",
      [jsId]
    );
    if (upd.affectedRows === 0) {
      return res.status(409).json({ error: `Your NSRP profile is already ${NSRP_STATUS_LABELS.submitted}`, nsrp_status: 'submitted' });
    }
    await notifyAdminsOfSubmission(
      db,
      seeker,
      seeker.nsrp_status === 'needs_revision' ? 'NSRP Profile Resubmitted' : 'New NSRP Profile Submitted',
      seeker.nsrp_status === 'needs_revision'
        ? 'revised and resubmitted their NSRP profile for PESO verification.'
        : 'submitted their NSRP profile for PESO verification.'
    );

    res.json({ message: 'NSRP profile submitted to PESO for verification', nsrp_status: 'submitted' });
  } catch (err) {
    console.error('[Submit NSRP]', err);
    res.status(500).json({ error: 'Failed to submit NSRP profile' });
  }
});

// POST /api/job-seeker/skills - replace skill set
router.post('/skills', async (req, res) => {
  const { skills } = req.body; // [{ skill_id, proficiency_level }]
  if (!Array.isArray(skills)) {
    return res.status(400).json({ error: 'skills must be an array' });
  }

  const conn = await db.getConnection();
  try {
    const jsId = await getJobSeekerId(req.user.id, conn);
    if (!jsId) return res.status(404).json({ error: 'Profile not found' });
    await conn.beginTransaction();

    const requirements = await replaceSkills(conn, jsId, skills);
    await conn.commit();

    res.json({ message: 'Skills updated', skills: await savedSkills(db, jsId), nsrp_status_changed_to: requirements.nsrp_status_changed_to });
  } catch (err) {
    await conn.rollback();
    console.error('[Skills POST]', err);
    res.status(500).json({ error: 'Failed to update skills' });
  } finally {
    conn.release();
  }
});

// DELETE /api/job-seeker/skills/:skillId
router.delete('/skills/:skillId', async (req, res) => {
  if (!/^\d+$/.test(String(req.params.skillId))) return res.status(404).json({ error: 'Skill not found' });
  const conn = await db.getConnection();
  try {
    const jsId = await getJobSeekerId(req.user.id, conn);
    if (!jsId) return res.status(404).json({ error: 'Profile not found' });

    await conn.beginTransaction();
    await lockJobSeeker(conn, jsId);
    await conn.query(
      'DELETE FROM job_seeker_skills WHERE job_seeker_id = ? AND skill_id = ?',
      [jsId, req.params.skillId]
    );
    const requirements = await refreshProfileCompleted(conn, jsId);
    await conn.commit();
    res.json({ message: 'Skill removed', nsrp_status_changed_to: requirements.nsrp_status_changed_to });
  } catch (err) {
    await conn.rollback();
    console.error('[Skills DELETE]', err);
    res.status(500).json({ error: 'Failed to remove skill' });
  } finally {
    conn.release();
  }
});

module.exports = router;
