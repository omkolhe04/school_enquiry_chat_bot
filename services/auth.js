/**
 * services/auth.js
 * Admin login: signed, expiring session tokens (HMAC-SHA256).
 * The password itself is never sent again after login and never stored in the browser.
 */

const crypto = require('crypto');

const TOKEN_HOURS = parseInt(process.env.ADMIN_SESSION_HOURS, 10) || 12;
const DEFAULT_PASSWORDS = new Set(['admin123', 'admin', 'password', 'changeme', 'change-me-to-a-strong-password']);

// Without ADMIN_SESSION_SECRET a random secret is used: admins must log in again after a restart.
const SECRET = process.env.ADMIN_SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const adminUser = () => process.env.ADMIN_USERNAME || 'admin';
const adminPass = () => process.env.ADMIN_PASSWORD || 'admin123';

function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function sign(data) {
  return crypto.createHmac('sha256', SECRET).update(data).digest('base64url');
}

function checkCredentials(username, password) {
  return safeEqual(username || '', adminUser()) && safeEqual(password || '', adminPass());
}

function issueToken(username) {
  const payload = Buffer.from(JSON.stringify({ u: username, exp: Date.now() + TOKEN_HOURS * 3600e3 })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

/** Returns the username for a valid, unexpired token, otherwise null. */
function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!safeEqual(sig, sign(payload))) return null;
  try {
    const { u, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return exp > Date.now() ? u : null;
  } catch { return null; }
}

/** Express middleware for admin-only routes. */
function adminAuth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const user  = verifyToken(token);
  if (!user) return res.status(401).json({ success: false, error: 'Session expired or invalid. Please log in again.' });
  req.adminUser = user;
  next();
}

/** Problems with the admin settings. In production these stop the server from starting. */
function configProblems() {
  const problems = [];
  if (!process.env.ADMIN_PASSWORD || DEFAULT_PASSWORDS.has(process.env.ADMIN_PASSWORD)) {
    problems.push('ADMIN_PASSWORD is missing or still a default value.');
  } else if (process.env.ADMIN_PASSWORD.length < 10) {
    problems.push('ADMIN_PASSWORD should be at least 10 characters.');
  }
  if (!process.env.ADMIN_SESSION_SECRET) {
    problems.push('ADMIN_SESSION_SECRET is not set (admins will be logged out on every restart).');
  }
  return problems;
}

module.exports = { checkCredentials, issueToken, verifyToken, adminAuth, configProblems, TOKEN_HOURS };
