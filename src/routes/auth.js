const {
  ROLE_LABELS,
  verifyPassword,
  createSession,
  clearSessionCookie,
  destroySession,
} = require('../auth');
const { sendJson, sendError, readJsonBody, cleanText } = require('../helpers');

function getRolePermissions(role) {
  const map = {
    superadmin: [
      'dashboard', 'users', 'branches', 'cards', 'team', 'groups',
      'courses', 'students', 'payments', 'cashier', 'sessions',
    ],
    admin: ['dashboard', 'cards', 'team', 'groups', 'students_view'],
    menejer: ['dashboard', 'cards_branch'],
    registrator: ['dashboard', 'students', 'courses', 'payments', 'cashier'],
    kassir: ['dashboard', 'cashier', 'payments'],
  };
  return map[role] || [];
}

function serializeUser(user) {
  return {
    id: user.id,
    full_name: user.full_name,
    username: user.username,
    phone: user.phone,
    role: user.role,
    role_label: ROLE_LABELS[user.role] || user.role,
    branch_id: user.branch_id,
    branch_name: user.branch_name || null,
    expires_at: user.expires_at || null,
    permissions: getRolePermissions(user.role),
  };
}

async function handleAuthRoutes(req, res, db, pathname, method, currentUser) {
  // POST /api/auth/login
  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await readJsonBody(req);
    const login = cleanText(body.username || body.login, 80);
    const password = String(body.password || '');
    const rememberMe = Boolean(body.rememberMe);

    if (!login || !password) {
      sendError(res, 400, 'Login va parolni kiriting');
      return true;
    }

    const userRow = db
      .prepare(
        `SELECT u.id, u.full_name, u.username, u.phone, u.password_hash, u.role,
                u.branch_id, u.is_active, b.name AS branch_name
         FROM users u
         LEFT JOIN branches b ON b.id = u.branch_id
         WHERE LOWER(u.username) = LOWER(?) OR u.phone = ?`
      )
      .get(login, login);

    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      sendError(res, 401, 'Login yoki parol noto‘g‘ri');
      return true;
    }

    if (!userRow.is_active) {
      sendError(res, 403, 'Bu akkaunt bloklangan. SuperAdmin bilan bog‘laning');
      return true;
    }

    const session = createSession(db, userRow.id, rememberMe);

    sendJson(
      res,
      200,
      {
        ok: true,
        message: 'Muvaffaqiyatli kirdingiz',
        rememberMe,
        user: serializeUser({ ...userRow, expires_at: session.expiresAt }),
      },
      { 'Set-Cookie': session.cookie }
    );
    return true;
  }

  // POST /api/auth/logout
  if (pathname === '/api/auth/logout' && method === 'POST') {
    destroySession(req, db);
    sendJson(
      res,
      200,
      { ok: true, message: 'Tizimdan chiqdingiz' },
      { 'Set-Cookie': clearSessionCookie() }
    );
    return true;
  }

  // GET /api/auth/me — Login saqlanishini tekshiruvchi asosiy endpoint
  if (pathname === '/api/auth/me' && method === 'GET') {
    if (!currentUser) {
      sendError(res, 401, 'Tizimga kirmagansiz');
      return true;
    }
    sendJson(res, 200, { ok: true, user: serializeUser(currentUser) });
    return true;
  }

  // GET /api/auth/sessions — Faol sessionlarni ko'rish (SuperAdmin: hammasi, boshqalar: o'ziniki)
  if (pathname === '/api/auth/sessions' && method === 'GET') {
    if (!currentUser) {
      sendError(res, 401, 'Avtorizatsiya talab qilinadi');
      return true;
    }
    const rows =
      currentUser.role === 'superadmin'
        ? db
            .prepare(
              `SELECT SUBSTR(s.token_hash, 1, 10) || '...' AS token_preview,
                      s.created_at, s.expires_at,
                      u.full_name, u.username, u.role
               FROM sessions s
               JOIN users u ON u.id = s.user_id
               WHERE s.expires_at > ?
               ORDER BY s.created_at DESC`
            )
            .all(new Date().toISOString())
        : db
            .prepare(
              `SELECT SUBSTR(s.token_hash, 1, 10) || '...' AS token_preview,
                      s.created_at, s.expires_at,
                      u.full_name, u.username, u.role
               FROM sessions s
               JOIN users u ON u.id = s.user_id
               WHERE s.user_id = ? AND s.expires_at > ?
               ORDER BY s.created_at DESC`
            )
            .all(currentUser.id, new Date().toISOString());

    sendJson(res, 200, { ok: true, sessions: rows });
    return true;
  }

  return false;
}

module.exports = { handleAuthRoutes, serializeUser, getRolePermissions };
