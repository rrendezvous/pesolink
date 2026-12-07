// ============================================================
// PESO Admin reports (temporary format until PESO confirms its own): read-only
//   GET  /api/admin/reports/sprs?from=YYYY-MM-DD&to=YYYY-MM-DD           the numbers (PESO Admin)
//   POST /api/admin/reports/sprs/pdf-link?from=YYYY-MM-DD&to=YYYY-MM-DD  a download link (PESO Admin)
//   GET  /api/admin/reports/peso?from=YYYY-MM-DD&to=YYYY-MM-DD           PESO's own reports: lists + numbers
//   POST /api/admin/reports/peso/link?from=...&to=...&format=xlsx|pdf    a download link; body: { prepared:
//        { name, position }, noted: { name, position } } (the signature names, typed on the Reports screen)
//   GET  /api/admin/reports/file/:code                                   the file (no login header; code checked)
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
const { buildPesoReports } = require('../services/pesoReports');
const { buildPesoReportXlsx, pesoReportFileName } = require('../services/pesoReportXlsx');
const { buildPesoReportPdf } = require('../services/pesoReportPdf');

const router = express.Router();
const AUDIENCE = 'report-pdf';
const LIFETIME_SECONDS = 120;
const downloadKey = () => crypto.createHmac('sha256', String(process.env.JWT_SECRET)).update('report-pdf-download').digest();

const SIG_MAX = 80;
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Signature names from the request body: short plain text only. */
function readSignatories(body) {
  const clean = (v) => [...String(v ?? '')].map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch)).join('').replace(/\s+/g, ' ').trim().slice(0, SIG_MAX);
  const person = (p) => ({ name: clean(p?.name), position: clean(p?.position) });
  return { prepared: person(body?.prepared), noted: person(body?.noted) };
}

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
    let file;
    let type = 'application/pdf';
    let name;
    if (claim.kind === 'peso') {
      const report = await buildPesoReports(db, period);
      const sig = readSignatories(claim.sig);
      if (claim.fmt === 'xlsx') {
        file = buildPesoReportXlsx(report, sig);
        type = XLSX_TYPE;
        name = pesoReportFileName(period.from, period.to, 'xlsx');
      } else {
        file = buildPesoReportPdf(report, sig);
        name = pesoReportFileName(period.from, period.to, 'pdf');
      }
    } else {
      file = buildReportPdf(await buildSprsReport(db, period));
      name = reportFileName(period.from, period.to);
    }
    res.set('Content-Type', type);
    res.set('Content-Disposition', `attachment; filename="${name}"`);
    res.set('Content-Length', String(file.length));
    res.send(file);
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

router.get('/peso', async (req, res) => {
  const period = readPeriod(req.query.from, req.query.to);
  if (period.error) return res.status(400).json({ error: period.error, code: 'BAD_PERIOD' });
  try {
    res.json(await buildPesoReports(db, period));
  } catch (err) {
    console.error('[Admin PESO Reports]', err);
    res.status(500).json({ error: 'Failed to make the report' });
  }
});

router.post('/peso/link', (req, res) => {
  const period = readPeriod(req.query.from, req.query.to);
  if (period.error) return res.status(400).json({ error: period.error, code: 'BAD_PERIOD' });
  const fmt = req.query.format;
  if (fmt !== 'xlsx' && fmt !== 'pdf') return res.status(400).json({ error: 'Choose Excel or PDF.', code: 'BAD_FORMAT' });
  const code = jwt.sign({ by: req.user.id, from: period.from, to: period.to, kind: 'peso', fmt, sig: readSignatories(req.body) }, downloadKey(), {
    audience: AUDIENCE, expiresIn: LIFETIME_SECONDS, algorithm: 'HS256',
  });
  res.json({ url: `/api/admin/reports/file/${code}`, expires_in: LIFETIME_SECONDS });
});

module.exports = router;
