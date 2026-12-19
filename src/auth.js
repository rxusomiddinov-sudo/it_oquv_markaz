const crypto = require('node:crypto');

const SESSION_COOKIE_NAME = 'academy_session';

/**
 * Parolni xavfsiz xeshlash (scrypt + har bir foydalanuvchi uchun tasodifiy salt).
 * Bazada hech qachon ochiq parol saqlanmaydi!
 */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * Kiritilgan parolni bazadagi xesh bilan xavfsiz solishtirish (timingSafeEqual).
 */
function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, originalHex] = storedHash.split(':');
  if (!salt || !originalHex) return false;

  const derived = crypto.scryptSync(String(password), salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

/**
 * Session tokenni bazaga saqlashdan oldin SHA-256 bilan xeshlaymiz.
 * Shunda hatto baza oqib chiqsa ham, foydalanuvchi sessioni o'g'irlanmaydi.
 */
function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function parseCookies(cookieHeader) {
  const result = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    result[key] = decodeURIComponent(val);
  }
  return result;
}

/**
 * Yangi session yaratish va SQLite bazasiga yozish (login saqlash).
 * rememberMe = true -> 30 kun, false -> 1 kun (24 soat).
 */
function createSession(db, userId, rememberMe = false) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const maxAgeSec = rememberMe ? 60 * 60 * 24 * 30 : 60 * 60 * 24;
  const expiresAt = new Date(Date.now() + maxAgeSec * 1000).toISOString();

  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
     VALUES (?, ?, ?, ?)`
  ).run(tokenHash, userId, expiresAt, new Date().toISOString());

  // HttpOnly — JavaScript (XSS) cookie'ni o'qiy olmaydi
  // SameSite=Lax — CSRF hujumlaridan asosiy himoya
  const cookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;

  return { rawToken, expiresAt, maxAgeSec, cookie };
}

function clearSessionCookie() {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

/**
 * Cookie'dan tokenni olib, bazadan foydalanuvchini topish.
 * Muddati o'tgan sessionlar avtomatik tozalanadi.
 */
function getSessionUser(req, db) {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return null;

  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT
         s.token_hash,
         s.expires_at,
         u.id,
         u.full_name,
         u.username,
         u.phone,
         u.role,
         u.branch_id,
         u.is_active,
         b.name AS branch_name
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN branches b ON b.id = u.branch_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash);

  if (!row) return null;

  if (new Date(row.expires_at).getTime() <= Date.now() || !row.is_active) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  return {
    id: row.id,
    full_name: row.full_name,
    username: row.username,
    phone: row.phone,
    role: row.role,
    branch_id: row.branch_id,
    branch_name: row.branch_name || null,
    expires_at: row.expires_at,
    token_hash: row.token_hash,
  };
}

function destroySession(req, db) {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

/**
 * Rollar bo'yicha ruxsatlar ro'yxati (RBAC).
 */
const ROLE_LABELS = {
  superadmin: 'SuperAdmin',
  admin: 'Admin',
  menejer: 'Menejer',
  registrator: 'Registrator',
  kassir: 'Kassir',
};

const ALL_ROLES = Object.keys(ROLE_LABELS);

module.exports = {
  SESSION_COOKIE_NAME,
  ROLE_LABELS,
  ALL_ROLES,
  hashPassword,
  verifyPassword,
  hashToken,
  parseCookies,
  createSession,
  clearSessionCookie,
  getSessionUser,
  destroySession,
};
