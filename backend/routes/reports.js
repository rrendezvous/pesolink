// ============================================================
// PESO Admin reports (temporary format until PESO confirms its own): read-only
//   GET  /api/admin/reports/sprs?from=YYYY-MM-DD&to=YYYY-MM-DD           the numbers (PESO Admin)
//   POST /api/admin/reports/sprs/pdf-link?from=YYYY-MM-DD&to=YYYY-MM-DD  a download link (PESO Admin)
//   GET  /api/admin/reports/file/:code                                   the PDF (no login header; code checked)
// The phone opens the PDF in the browser, which cannot send the app's login header, so the app first asks
// for a short-lived link, as for the NSRP Form 1 PDF. The code is signed with its own key (derived from
// JWT_SECRET), so it can never be used as a login token or as an NSRP download code, and the reverse. It
// expires after 2 minutes, and the PESO Admin account must still be active when the file is downloaded.
// ============================================================
const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { readPeriod, buildSprsReport } = require('../services/sprsReport');
const { buildReportPdf, reportFileName } = require('../services/reportPdf');

const router = express.Router();
const AUDIENCE = 'report-pdf';
const LIFETIME_SECONDS = 120;
const downloadKey = () => crypto.createHmac('sha256', String(process.env.JWT_SECRET)).update('report-pdf-download').digest();

// Plain-text answers for the browser (it shows these instead of a JSON error).
const fail = (res, status, message) => res.status(status).type('text/plain; charset=utf-8').send(message);

// GET /api/admin/reports/file/:code - declared before the login check below (the browser has no login header).
router.get('/file/:code', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  let claim;
  try {
    claim = jwt.verify(req.params.code, downloadKey(), { audience: AUDIENCE, algorithms: ['HS256'] });
  } catch {
    return fail(res, 401, 'This download link has expired. Please go back to the app and tap Download PDF again.');
  }
  const period = readPeriod(claim.from, claim.to);
  if (period.error) return fail(res, 400, period.error);
  try {
    const [users] = await db.query('SELECT role, account_status FROM users WHERE id = ?', [claim.by]);
    const user = users[0];
    if (!user || user.role !== 'admin' || user.account_status !== 'active') {
      return fail(res, 403, 'This account can no longer download reports.');
    }
    const pdf = buildReportPdf(await buildSprsReport(db, period));
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `attachment; filename="${reportFileName(period.from, period.to)}"`);
    res.set('Content-Length', String(pdf.length));
    res.send(pdf);
  } catch (err) {
    console.error('[Report PDF file]', err.message);
    fail(res, 500, 'Could not make the report. Please try again.');
  }
});

router.use(authenticate, requireRole('admin'));

router.get('/sprs', async (req, res) => {
  const period = readPeriod(req.query.from, req.query.to);
  if (period.error) return res.status(400).json({ error: period.error, code: 'BAD_PERIOD' });
  try {
    res.json(await buildSprsReport(db, period));
  } catch (err) {
    console.error('[Admin Report]', err);
    res.status(500).json({ error: 'Failed to make the report' });
  }
});

router.post('/sprs/pdf-link', (req, res) => {
  const period = readPeriod(req.query.from, req.query.to);
  if (period.error) return res.status(400).json({ error: period.error, code: 'BAD_PERIOD' });
  const code = jwt.sign({ by: req.user.id, from: period.from, to: period.to }, downloadKey(), {
    audience: AUDIENCE, expiresIn: LIFETIME_SECONDS, algorithm: 'HS256',
  });
  res.json({ url: `/api/admin/reports/file/${code}`, expires_in: LIFETIME_SECONDS });
});

module.exports = router;
