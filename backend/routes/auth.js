// ============================================================
// Auth Routes - Register, Login, Get Current User
// ============================================================
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { attachNsrp } = require('../services/nsrpStore');
const { isValidEmail, INVALID_EMAIL_MESSAGE } = require('../services/email');
const { authenticate } = require('../middleware/auth');
const { inputTooLongMessage } = require('../services/inputTooLong');

const router = express.Router();

// POST /api/auth/register
router.post('/register', async (req, res) => {
  const { email, password, role, profile } = req.body;

  if (!email || !password || !role) {
    return res.status(400).json({ error: 'Email, password and role are required' });
  }
  const cleanEmail = String(email).trim().toLowerCase();
  if (!cleanEmail) {
    return res.status(400).json({ error: 'Email, password and role are required' });
  }
  if (!isValidEmail(cleanEmail)) {
    return res.status(400).json({ error: INVALID_EMAIL_MESSAGE });
  }
  if (role !== 'job_seeker') {
    return res.status(400).json({
      error: 'Self-registration is only available for job seekers. Employer accounts are created by PESO Admin.',
    });
  }
  if (typeof password !== 'string' || password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  let conn;
  try {
    conn = await db.getConnection();
    await conn.beginTransaction();

    // Check if email exists
    const [existing] = await conn.query('SELECT id FROM users WHERE email = ?', [cleanEmail]);
    if (existing.length > 0) {
      await conn.rollback();
      return res.status(409).json({ error: 'Email already registered' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const userStatus = 'active';

    const [userResult] = await conn.query(
      'INSERT INTO users (email, password_hash, role, account_status) VALUES (?, ?, ?, ?)',
      [cleanEmail, passwordHash, role, userStatus]
    );
    const userId = userResult.insertId;

    // Only job_seeker self-registration is allowed; employer accounts are admin-created.
    await conn.query(
      `INSERT INTO job_seekers (user_id, first_name, last_name, contact_number)
       VALUES (?, ?, ?, ?)`,
      [
        userId,
        // NSRP Form 1 asks for names in block letters (same rule as the NSRP profile).
        String(profile?.first_name || '').toUpperCase(),
        String(profile?.last_name || '').toUpperCase(),
        profile?.contact_number || '',
      ]
    );

    await conn.commit();

    const token = jwt.sign(
      { id: userId, email: cleanEmail, role },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN }
    );

    res.status(201).json({
      message: 'Registration successful',
      token,
      user: { id: userId, email: cleanEmail, role, account_status: userStatus },
    });
  } catch (err) {
    if (conn) await conn.rollback();
    // Same email sent twice at the same moment: the second one loses the race at the database
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Email already registered' });
    const tooLong = inputTooLongMessage(err);
    if (tooLong) return res.status(400).json({ error: tooLong, code: 'TOO_LONG' });
    console.error('[Register Error]', err);
    res.status(500).json({ error: 'Registration failed' });
  } finally {
    if (conn) conn.release();
  }
});

// POST /api/auth/login
// One sign-in for all three roles (final defense revision, Dec 2026): the role comes from the account itself,
// and the app opens that role's screens. `role` is optional; when an older app version still sends one, it must
// be valid and match the account, as before.
router.post('/login', async (req, res) => {
  const { email, password, role } = req.body;
  const allowedRoles = ['job_seeker', 'employer', 'admin'];
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }
  // A password that is not text (a number, a list ...) can never match: same answer as a wrong password
  if (typeof password !== 'string') {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  if (role !== undefined && role !== null && role !== '' && !allowedRoles.includes(role)) {
    return res.status(400).json({ error: 'Invalid account role' });
  }

  const cleanEmail = String(email).trim().toLowerCase();

  try {
    const [rows] = await db.query('SELECT * FROM users WHERE email = ?', [cleanEmail]);
    if (rows.length === 0) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    const user = rows[0];

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    if (user.account_status !== 'active') {
      const error = user.account_status === 'pending'
        ? 'Account pending PESO admin approval.'
        : 'Account suspended. Contact PESO admin.';
      return res.status(403).json({ error });
    }

    if (role && user.role !== role) {
      return res.status(403).json({ error: 'Selected login role does not match this account.' });
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN }
    );

    res.json({
      message: 'Login successful',
      token,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        account_status: user.account_status,
      },
    });
  } catch (err) {
    console.error('[Login Error]', err);
    res.status(500).json({ error: 'Login failed' });
  }
});

// GET /api/auth/me
router.get('/me', authenticate, async (req, res) => {
  try {
    const [users] = await db.query(
      'SELECT id, email, role, account_status, created_at FROM users WHERE id = ?',
      [req.user.id]
    );
    if (users.length === 0) return res.status(404).json({ error: 'User not found' });

    const user = users[0];
    let profile = null;

    if (user.role === 'job_seeker') {
      const [js] = await db.query('SELECT * FROM job_seekers WHERE user_id = ?', [user.id]);
      await attachNsrp(db, js);
      profile = js[0] || null;
    } else if (user.role === 'employer') {
      const [emp] = await db.query('SELECT * FROM employers WHERE user_id = ?', [user.id]);
      profile = emp[0] || null;
    } else if (user.role === 'admin') {
      const [adm] = await db.query('SELECT * FROM peso_admins WHERE user_id = ?', [user.id]);
      profile = adm[0] || null;
    }

    res.json({ user, profile });
  } catch (err) {
    console.error('[Me Error]', err);
    res.status(500).json({ error: 'Failed to fetch user' });
  }
});

module.exports = router;
