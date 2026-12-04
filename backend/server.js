// ============================================================
// PESO-Link MisOr - Main Server (Node.js + Express + MySQL)
// IT323 Applications Development and Emerging Technology Final Project
// ============================================================
const express = require('express');
const cors = require('cors');
require('dotenv').config();

// Verify critical environment variables early
const REQUIRED_ENVS = ['JWT_SECRET', 'DB_NAME', 'DB_HOST'];
const missingEnvs = REQUIRED_ENVS.filter((key) => !process.env[key]);
if (missingEnvs.length > 0) {
  console.warn(`[Server Warning] Missing environment variables in .env: ${missingEnvs.join(', ')}`);
}

const authRoutes = require('./routes/auth');
const jobSeekerRoutes = require('./routes/jobSeeker');
const nsrpRoutes = require('./routes/nsrp');
const nsrpPdfRoutes = require('./routes/nsrpPdf');
const jobsRoutes = require('./routes/jobs');
const applicationsRoutes = require('./routes/applications');
const employerRoutes = require('./routes/employer');
const adminRoutes = require('./routes/admin');
const reportRoutes = require('./routes/reports');
const adminEncodeRoutes = require('./routes/adminEncode');
const miscRoutes = require('./routes/misc');

const app = express();
const PORT = parseInt(process.env.PORT, 10) || 8001;

app.use(cors());
app.use(express.json({ limit: '15mb' })); // base64 image uploads
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'PESO-Link MisOr Backend',
    timestamp: new Date().toISOString(),
  });
});

// Mount routes (all /api prefixed)
app.use('/api/auth', authRoutes);
app.use('/api/job-seeker', jobSeekerRoutes);
app.use('/api/nsrp', nsrpRoutes);
app.use('/api/nsrp-pdf', nsrpPdfRoutes);
app.use('/api/jobs', jobsRoutes);
app.use('/api/applications', applicationsRoutes);
app.use('/api/employer', employerRoutes);
app.use('/api/admin/reports', reportRoutes);
app.use('/api/admin/encode', adminEncodeRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api', miscRoutes);

// 404 handler
app.use('/api/*', (req, res) => {
  res.status(404).json({ error: 'Endpoint not found' });
});

// Global error handler
app.use((err, req, res, next) => {
  // A request body over the size limit (for example a very large photo) is the sender's problem: say so.
  if (err.type === 'entity.too.large') {
    console.error('[Server Error] request too large', err.length);
    return res.status(413).json({ error: 'This file is too large to send. Take the photo again or pick a smaller copy of the image.' });
  }
  console.error('[Server Error]', err);
  res.status(500).json({ error: 'Internal server error' });
});

// Keep older databases compatible with the per-job PESO referral workflow fields.
require('./migrate-referral-workflow').ensureReferralWorkflowColumns()
  // Keep the skills list current (adds new skills, keeps existing IDs).
  .then(() => require('./seed-skills').syncSkills(require('./db')))
  .catch((err) => console.error('[Migration] Referral workflow columns check failed:', err.message));

// Express 4 does not catch errors from async route code outside a try block (e.g. db.getConnection()
// while MySQL is briefly unavailable). Log them instead of letting Node stop the whole server.
process.on('unhandledRejection', (err) => {
  console.error('[Unhandled Rejection]', err && err.message ? err.message : err);
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[Server] PESO-Link MisOr backend running on http://0.0.0.0:${PORT}`);
  console.log(`[Server] Health: http://localhost:${PORT}/api/health`);
});

// Optional second reader for handwritten NSRP answers (see services/ocrHelper.js and ocr-helper/README.md).
require('./services/ocrHelper').startLocalHelper();
