// ============================================================
// Filled NSRP Form 1 PDF download
// The phone opens the PDF in the browser, which cannot send the app's login header. So the app first asks
// for a download link (with its normal login), and the link carries a short-lived download code:
//   POST /api/nsrp-pdf/link              job seeker: own form
//   POST /api/nsrp-pdf/link/:jobSeekerId PESO Admin: any job seeker's form
//   GET  /api/nsrp-pdf/file/:code        the PDF (no login header; the code is checked instead)
// The code is signed with a key derived from JWT_SECRET, so it can never be used as a login token, and a
// login token can never be used as a download code. It expires after 2 minutes, and the account that asked
// for it must still be active (and, for a job seeker, still own the form) when the file is downloaded.
// ============================================================
const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { attachNsrp } = require('../services/nsrpStore');
const { authenticate } = require('../middleware/auth');
const { buildNsrpPdf } = require('../services/nsrpPdf');

const router = express.Router();
const AUDIENCE = 'nsrp-pdf';
const LIFETIME_SECONDS = 120;

const downloadKey = () => crypto.createHmac('sha256', String(process.env.JWT_SECRET)).update('nsrp-pdf-download').digest();

function linkFor(req, jobSeekerId) {
  const code = jwt.sign({ by: req.user.id, role: req.user.role, js: jobSeekerId }, downloadKey(), {
    audience: AUDIENCE, expiresIn: LIFETIME_SECONDS, algorithm: 'HS256',
  });
  return { url: `/api/nsrp-pdf/file/${code}`, expires_in: LIFETIME_SECONDS };
}

// POST /api/nsrp-pdf/link - a job seeker's own form
router.post('/link', authenticate, async (req, res) => {
  if (req.user.role !== 'job_seeker') return res.status(403).json({ error: 'Insufficient permissions' });
  try {
    const [rows] = await db.query('SELECT id FROM job_seekers WHERE user_id = ?', [req.user.id]);
    if (!rows.length) return res.status(404).json({ error: 'Profile not found' });
    res.json(linkFor(req, rows[0].id));
  } catch (err) {
    console.error('[NSRP PDF link]', err.message);
    res.status(500).json({ error: 'Could not prepare the NSRP form. Please try again.' });
  }
});

// POST /api/nsrp-pdf/link/:jobSeekerId - PESO Admin, any job seeker
router.post('/link/:jobSeekerId', authenticate, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Insufficient permissions' });
  const id = Number(req.params.jobSeekerId);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid job seeker' });
  try {
    const [rows] = await db.query('SELECT id FROM job_seekers WHERE id = ?', [id]);
    if (!rows.length) return res.status(404).json({ error: 'Job seeker not found' });
    res.json(linkFor(req, id));
  } catch (err) {
    console.error('[NSRP PDF link]', err.message);
    res.status(500).json({ error: 'Could not prepare the NSRP form. Please try again.' });
  }
});

// Plain-text answers for the browser (it shows these instead of a JSON error).
const fail = (res, status, message) => res.status(status).type('text/plain; charset=utf-8').send(message);
const fileName = (row) => {
  const part = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toUpperCase();
  const name = [part(row.last_name), part(row.first_name)].filter(Boolean).join('-');
  return `NSRP-Form-1${name ? `-${name}` : ''}.pdf`;
};

// GET /api/nsrp-pdf/file/:code
router.get('/file/:code', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  let claim;
  try {
    claim = jwt.verify(req.params.code, downloadKey(), { audience: AUDIENCE, algorithms: ['HS256'] });
  } catch {
    return fail(res, 401, 'This download link has expired. Please go back to the app and tap Download again.');
  }
  try {
    const [users] = await db.query('SELECT id, role, account_status FROM users WHERE id = ?', [claim.by]);
    const user = users[0];
    if (!user || user.role !== claim.role || user.account_status !== 'active') {
      return fail(res, 403, 'This account can no longer download the form.');
    }
    const [rows] = await db.query('SELECT * FROM job_seekers WHERE id = ?', [claim.js]);
    const row = rows[0];
    if (!row) return fail(res, 404, 'Job seeker not found.');
    await attachNsrp(db, row);
    const allowed = (user.role === 'job_seeker' && row.user_id === user.id) || user.role === 'admin';
    if (!allowed) return fail(res, 403, 'This account can no longer download the form.');

    const { pdf } = buildNsrpPdf(row);
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `attachment; filename="${fileName(row)}"`);
    res.set('Content-Length', String(pdf.length));
    res.send(pdf);
  } catch (err) {
    console.error('[NSRP PDF file]', err.message);
    fail(res, 500, 'Could not prepare the NSRP form. Please try again.');
  }
});

module.exports = router;
