// ============================================================
// NSRP Form Upload + OCR Routes
// OCR is optional and assistive only.
// - Extracted data is placed into editable fields only.
// - The user must review, edit, and manually confirm before save.
// - OCR does not validate identity, screen, rank, recommend, or decide.
// ============================================================
const express = require('express');
const db = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const nsrpOcr = require('../services/nsrpOcr');
const { refreshProfileCompleted } = require('../services/nsrpProfileValidation');
const { lockJobSeeker, fingerprintsBeforeEdit } = require('../services/nsrpReview');
const { normalizeNsrpProfile, toBlockLetters, dateOfBirthError } = require('../services/nsrpForm');
const { attachNsrp, saveNsrpFull } = require('../services/nsrpStore');
const { inputTooLongMessage } = require('../services/inputTooLong');

const router = express.Router();
router.use(authenticate, requireRole('job_seeker'));

const OCR_MAX_IMAGE_BYTES = 18 * 1024 * 1024;

// Each scan uses a few hundred MB of memory while it runs, so only a few run at the same time (OCR_CONCURRENCY,
// default 2); others wait their turn instead of running the server out of memory.
const OCR_CONCURRENCY = Math.max(1, parseInt(process.env.OCR_CONCURRENCY || '2', 10) || 2);
let ocrRunning = 0;
const ocrWaiting = [];
async function withOcrSlot(job) {
  if (ocrRunning >= OCR_CONCURRENCY) await new Promise((resolve) => ocrWaiting.push(resolve));
  ocrRunning += 1;
  try {
    return await job();
  } finally {
    ocrRunning -= 1;
    const next = ocrWaiting.shift();
    if (next) next();
  }
}

function detectImageType(buffer) {
  if (!buffer || buffer.length < 12) return '';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg';
  if (buffer.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buffer.slice(0, 3).toString('ascii') === 'GIF') return 'gif';
  if (buffer.slice(0, 2).toString('ascii') === 'BM') return 'bmp';
  if (buffer.slice(0, 4).toString('ascii') === 'RIFF' && buffer.slice(8, 12).toString('ascii') === 'WEBP') return 'webp';
  if (buffer.slice(0, 2).toString('ascii') === 'P1' || buffer.slice(0, 2).toString('ascii') === 'P4') return 'pbm';
  return '';
}

function stripImageDataUrl(imageBase64) {
  return String(imageBase64 || '').replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
}

// `queryable`: pass the connection a route already holds, so it never waits for a second pool connection
// (with every connection held by waiting routes, that could hang). Call it before beginTransaction: a read
// inside the transaction would fix its snapshot before the job seeker row lock is taken.
async function getJobSeekerId(userId, queryable = db) {
  const [rows] = await queryable.query('SELECT id FROM job_seekers WHERE user_id = ?', [userId]);
  return rows[0]?.id || null;
}

function hasUsableRegionText(ocrRegions) {
  return Object.entries(ocrRegions || {})
    .some(([key, value]) => !key.startsWith('__') && typeof value === 'string' && value.trim().length > 0);
}

function ocrFailureStatus(errorMessage) {
  if (!errorMessage) return 'no_text';
  if (/timed out/i.test(errorMessage)) return 'timeout';
  // A damaged or unsupported file (for example a half-downloaded photo) cannot be opened at all.
  if (/cannot be read|pix not read|attempting to read image|unsupported|unknown format/i.test(errorMessage)) return 'unreadable_image';
  return 'backend_error';
}

async function storeOcrResult(uploadId, payload) {
  try {
    await db.query(
      'UPDATE uploaded_nsrp_forms SET ocr_extracted_data = ? WHERE id = ?',
      [JSON.stringify(payload), uploadId],
    );
  } catch (_) {
    // OCR cache write failure must not block manual encoding/review.
  }
}

// Undoing a transaction must never throw inside an error handler: if the connection is already gone
// (for example MySQL dropped it), the request still has to be answered.
async function safeRollback(conn) {
  try { await conn.rollback(); } catch (_) { /* connection already closed */ }
}

// An unconfirmed scan counts only when OCR read the form (stored ocr_status "fields_extracted"); failed readings
// (blurry photo, not a form, error) and uploads never read do not.
const READ_OK = `COALESCE(JSON_UNQUOTE(JSON_EXTRACT(ocr_extracted_data, '$.ocr_status')) = 'fields_extracted', FALSE)`;

// GET /api/nsrp/scan-history - the job seeker's earlier scans, so the app can warn before a new scan that
// may enter the same form twice: confirmed scans (saved into the profile) and scans never confirmed.
router.get('/scan-history', async (req, res) => {
  try {
    const jsId = await getJobSeekerId(req.user.id);
    if (!jsId) return res.status(404).json({ error: 'Profile not found' });
    const [[row]] = await db.query(
      `SELECT COALESCE(SUM(ocr_confirmed = TRUE), 0) AS confirmed_uploads,
              MAX(CASE WHEN ocr_confirmed = TRUE THEN uploaded_at END) AS last_confirmed_at,
              COALESCE(SUM(${READ_OK} AND NOT (ocr_confirmed <=> TRUE)), 0) AS unconfirmed_uploads,
              MAX(CASE WHEN ${READ_OK} AND NOT (ocr_confirmed <=> TRUE) THEN uploaded_at END) AS last_upload_at
       FROM uploaded_nsrp_forms WHERE job_seeker_id = ?`,
      [jsId],
    );
    res.json({
      confirmed_uploads: Number(row.confirmed_uploads),
      last_confirmed_at: row.last_confirmed_at,
      unconfirmed_uploads: Number(row.unconfirmed_uploads),
      last_upload_at: row.last_upload_at,
    });
  } catch (err) {
    console.error('[NSRP scan history]', err.message);
    res.status(500).json({ error: 'Failed to load scan history' });
  }
});

// POST /api/nsrp/upload
router.post('/upload', async (req, res) => {
  const { image_base64 } = req.body;
  if (!image_base64) return res.status(400).json({ error: 'image_base64 is required' });

  const conn = await db.getConnection();
  try {
    const jsId = await getJobSeekerId(req.user.id, conn);
    if (!jsId) return res.status(404).json({ error: 'Profile not found' });

    // A new upload is part of what PESO reviews, so it takes the same lock as PESO's decision.
    await conn.beginTransaction();
    await lockJobSeeker(conn, jsId);
    const [result] = await conn.query(
      'INSERT INTO uploaded_nsrp_forms (job_seeker_id, image_base64, ocr_confirmed) VALUES (?, ?, FALSE)',
      [jsId, image_base64],
    );
    await conn.commit();
    res.status(201).json({ message: 'NSRP form uploaded', upload_id: result.insertId });
  } catch (err) {
    await safeRollback(conn);
    console.error('[NSRP Upload]', err.code || err.message);
    // MySQL refuses a query bigger than its max_allowed_packet setting.
    if (err.code === 'ER_NET_PACKET_TOO_LARGE' || /max_allowed_packet|packet bigger/i.test(err.message || '')) {
      return res.status(413).json({ error: 'This photo is too large to save. Take it again or pick a smaller copy of the image.' });
    }
    res.status(500).json({ error: 'Failed to upload NSRP form' });
  } finally {
    conn.release();
  }
});

// POST /api/nsrp/extract
router.post('/extract', async (req, res) => {
  const { upload_id } = req.body;
  const emptyEditable = nsrpOcr.emptyEditable();

  let jsId;
  try {
    jsId = await getJobSeekerId(req.user.id);
  } catch (err) {
    console.error('[NSRP Extract profile]', err);
    return res.status(500).json({ error: 'Failed to load profile' });
  }
  if (!jsId) return res.status(404).json({ error: 'Profile not found' });

  let imageBuffer = null;
  try {
    if (!upload_id) return res.status(400).json({ error: 'upload_id is required' });
    const [rows] = await db.query(
      'SELECT id, image_base64 FROM uploaded_nsrp_forms WHERE id = ? AND job_seeker_id = ?',
      [upload_id, jsId],
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Upload not found' });

    const b64 = stripImageDataUrl(rows[0].image_base64);
    imageBuffer = Buffer.from(b64, 'base64');
    if (imageBuffer.length === 0) throw new Error('Empty image data');
    if (imageBuffer.length > OCR_MAX_IMAGE_BYTES) {
      return res.status(413).json({ error: 'NSRP image is too large for OCR. Please upload a clearer compressed JPEG or PNG.' });
    }
    if (!detectImageType(imageBuffer)) {
      return res.status(400).json({ error: 'Unsupported image format. Please upload a JPEG, PNG, BMP, GIF, WebP, or PBM image.' });
    }
  } catch (err) {
    console.error('[NSRP Extract pre]', err);
    return res.status(400).json({ error: 'Could not load uploaded image' });
  }

  let Tesseract;
  try {
    Tesseract = require('tesseract.js');
  } catch (_) {
    return res.json({
      success: false,
      extracted_data: emptyEditable,
      raw_text: '',
      ocr_regions: {},
      ocr_status: 'backend_error',
      field_count: 0,
      notice: 'OCR engine unavailable. Please encode the NSRP-based profile manually below.',
      error_message: 'tesseract.js not installed',
    });
  }

  let rawText = '';
  let ocrRegions = {};
  let ocrError = null;
  let pageType = '';
  try {
    const ocrResult = await withOcrSlot(() => nsrpOcr.recognizeNsrpImage(Tesseract, imageBuffer));
    rawText = ocrResult.rawText || '';
    ocrRegions = ocrResult.regions || {};
    pageType = ocrResult.pageType || ocrRegions.__page_type || '';
  } catch (err) {
    // Tesseract sometimes rejects with plain text instead of an Error.
    ocrError = (err && (err.message || String(err))) || 'OCR failed';
    console.warn('[NSRP OCR]', ocrError);
  }

  if ((!rawText || rawText.trim().length === 0) && !hasUsableRegionText(ocrRegions)) {
    const ocrStatus = ocrFailureStatus(ocrError);
    await storeOcrResult(upload_id, { raw_text: '', regions: ocrRegions, parsed: emptyEditable, ocr_status: ocrStatus, page_type: pageType });
    return res.json({
      success: false,
      extracted_data: emptyEditable,
      raw_text: '',
      ocr_regions: ocrRegions,
      ocr_status: ocrStatus,
      page_type: pageType,
      field_count: 0,
      notice: ocrStatus === 'unreadable_image'
        ? 'This image could not be opened (the file may be damaged or in an unsupported format). Take the photo again or pick another image.'
        : ocrStatus === 'timeout'
        ? 'OCR timed out before the backend finished reading the form. Please try a clearer compressed image or encode manually below.'
        : 'OCR could not extract text from this image. Please encode the NSRP-based profile manually below.',
      error_message: ocrError || 'No text detected',
    });
  }

  const parsed = nsrpOcr.parseNsrpText(rawText, ocrRegions);
  const fieldCount = nsrpOcr.countExtractedFields(parsed);
  const notNsrp = pageType === 'unknown';
  const ocrStatus = notNsrp ? 'not_nsrp' : (fieldCount > 0 ? 'fields_extracted' : 'no_fields');
  // Review aids only: fields that look unreadable, uncertain or badly formatted. Unflagged fields can still be wrong.
  const reviewFlags = notNsrp ? [] : nsrpOcr.reviewFlags(parsed, ocrRegions);

  await storeOcrResult(upload_id, { raw_text: rawText, regions: ocrRegions, parsed, ocr_status: ocrStatus, field_count: fieldCount, page_type: pageType, review_flags: reviewFlags });

  return res.json({
    success: !notNsrp && fieldCount > 0,
    extracted_data: parsed,
    raw_text: rawText,
    ocr_regions: ocrRegions,
    ocr_status: ocrStatus,
    page_type: pageType,
    field_count: fieldCount,
    review_flags: reviewFlags,
    notice: notNsrp
      ? 'This image does not look like page 1 or page 2 of NSRP Form 1, so nothing was filled in. Scan the form page itself, or encode the NSRP-based profile manually below.'
      : fieldCount > 0
      ? 'OCR is assistive only. Extracted text has been placed into editable fields. Please review, edit, and manually confirm every field before saving. OCR does not validate, rank, screen, recommend, or decide for any applicant.'
      : 'OCR ran, but no reliable NSRP fields could be extracted. Please encode the NSRP-based profile manually below.',
  });
});

// POST /api/nsrp/confirm
router.post('/confirm', async (req, res) => {
  const { upload_id, upload_ids, confirmed_data } = req.body;
  if (!confirmed_data) return res.status(400).json({ error: 'confirmed_data is required' });
  const dobError = dateOfBirthError(confirmed_data.date_of_birth);
  if (dobError) return res.status(400).json({ error: dobError });

  const conn = await db.getConnection();
  try {
    const jsId = await getJobSeekerId(req.user.id, conn);
    if (!jsId) return res.status(404).json({ error: 'Profile not found' });
    await conn.beginTransaction();

    // OCR confirm only adds or replaces what was reviewed; blank values never erase saved profile data
    // (scanning page 2 must not clear the page-1 fields, and vice versa).
    await lockJobSeeker(conn, jsId);
    const before = await fingerprintsBeforeEdit(conn, jsId);
    const [currentRows] = await conn.query('SELECT * FROM job_seekers WHERE id = ?', [jsId]);
    const current = currentRows[0];
    await attachNsrp(conn, current);
    let currentFull = current.nsrp_full_data || {};
    if (typeof currentFull === 'string') {
      try { currentFull = JSON.parse(currentFull); } catch { currentFull = {}; }
    }
    const filled = (v) => {
      if (Array.isArray(v)) return v.some(filled);
      if (v && typeof v === 'object') return Object.values(v).some(filled);
      if (typeof v === 'boolean') return v;
      return String(v ?? '').trim() !== '';
    };
    const incomingFull = confirmed_data.nsrp_full_data || {};
    const mergedFull = { ...currentFull };
    for (const [key, value] of Object.entries(incomingFull)) {
      if (!filled(value)) continue;
      // Education levels and language rows merge one level/row at a time.
      mergedFull[key] = (key === 'education' || key === 'languages') && value && typeof value === 'object'
        ? { ...(currentFull[key] || {}), ...Object.fromEntries(Object.entries(value).filter(([, row]) => filled(row))) }
        : value;
    }
    const BASE = [
      'first_name', 'middle_name', 'last_name', 'date_of_birth', 'gender', 'civil_status', 'contact_number',
      'address', 'city', 'province', 'education_level', 'course', 'years_of_experience', 'employment_status',
      'preferred_occupation',
    ];
    const mergedBase = Object.fromEntries(BASE.map((k) => [k, filled(confirmed_data[k]) && confirmed_data[k] !== 0 ? confirmed_data[k] : current[k]]));
    const d = normalizeNsrpProfile(toBlockLetters({ ...mergedBase, nsrp_full_data: mergedFull }));

    await conn.query(
      `UPDATE job_seekers SET
         first_name=?, middle_name=?, last_name=?, date_of_birth=?, gender=?,
         civil_status=?, contact_number=?, address=?, city=?, province=?,
         education_level=?, course=?, years_of_experience=?, employment_status=?,
         preferred_occupation=?
       WHERE id=?`,
      [
        ...BASE.map((k) => (k === 'years_of_experience' ? (d[k] || 0) : (d[k] || null))),
        jsId,
      ],
    );
    await saveNsrpFull(conn, jsId, d.nsrp_full_data);
    const requirements = await refreshProfileCompleted(conn, jsId, before);

    // Mark every page scanned into this review as confirmed (only the job seeker's own uploads).
    const confirmedIds = [...new Set([upload_id, ...(Array.isArray(upload_ids) ? upload_ids : [])]
      .map(Number).filter((id) => Number.isInteger(id) && id > 0))];
    if (confirmedIds.length) {
      await conn.query(
        'UPDATE uploaded_nsrp_forms SET ocr_confirmed = TRUE WHERE id IN (?) AND job_seeker_id = ?',
        [confirmedIds, jsId],
      );
    }

    await conn.commit();
    res.json({
      message: 'NSRP data confirmed and saved to profile',
      nsrp_status_changed_to: requirements.nsrp_status_changed_to,
    });
  } catch (err) {
    await safeRollback(conn);
    const tooLong = inputTooLongMessage(err);
    if (tooLong) return res.status(400).json({ error: tooLong, code: 'TOO_LONG' });
    console.error('[NSRP Confirm]', err);
    res.status(500).json({ error: 'Failed to save confirmed data' });
  } finally {
    conn.release();
  }
});

module.exports = router;
