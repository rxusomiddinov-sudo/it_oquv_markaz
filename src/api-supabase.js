// Complete async API router backed by Supabase PostgreSQL & Supabase Storage.
// Used by Vercel Serverless Functions (api/index.js) AND local server when SUPABASE_* env vars are set.

const crypto = require('node:crypto');
const {
  SESSION_COOKIE_NAME,
  ROLE_LABELS,
  ALL_ROLES,
  hashPassword,
  verifyPassword,
  hashToken,
  parseCookies,
  clearSessionCookie,
} = require('./auth');
const { getRolePermissions } = require('./routes/auth');
const {
  sendJson,
  sendError,
  readJsonBody,
  cleanText,
  toInt,
  isValidUrlOrPath,
  formatDateTimeUz,
} = require('./helpers');
const { saveBase64Upload } = require('./uploads');
const { supabaseRest, isSupabaseEnabled, getSupabaseConfig } = require('./supabase');

const VALID_SECTIONS = ['hero', 'features', 'courses_promo', 'gallery', 'branch_highlight'];
const VALID_TEAM_TYPES = ['teacher', 'support_teacher', 'interview'];

function eq(v) {
  return `eq.${encodeURIComponent(String(v))}`;
}

function serializeUser(u) {
  return {
    id: u.id,
    full_name: u.full_name,
    username: u.username,
    phone: u.phone,
    role: u.role,
    role_label: ROLE_LABELS[u.role] || u.role,
    branch_id: u.branch_id,
    branch_name: u.branch_name || null,
    expires_at: u.expires_at || null,
    permissions: getRolePermissions(u.role),
  };
}

function getCookieFlags() {
  return process.env.VERCEL || process.env.NODE_ENV === 'production'
    ? 'Path=/; HttpOnly; SameSite=Lax; Secure'
    : 'Path=/; HttpOnly; SameSite=Lax';
}

async function createSupabaseSession(userId, rememberMe = false) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const maxAgeSec = rememberMe ? 60 * 60 * 24 * 30 : 60 * 60 * 24;
  const expiresAt = new Date(Date.now() + maxAgeSec * 1000).toISOString();

  await supabaseRest('sessions', 'POST', {
    body: {
      token_hash: tokenHash,
      user_id: userId,
      expires_at: expiresAt,
      created_at: new Date().toISOString(),
    },
    prefer: 'return=minimal',
  });

  const cookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; ${getCookieFlags()}; Max-Age=${maxAgeSec}`;
  return { expiresAt, cookie };
}

async function getSupabaseSessionUser(req) {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return null;

  const tokenHash = hashToken(rawToken);
  const rows = await supabaseRest('sessions', 'GET', {
    query: `select=token_hash,expires_at,user_id&token_hash=${eq(tokenHash)}&limit=1`,
  });
  const sess = rows && rows[0];
  if (!sess) return null;

  if (new Date(sess.expires_at).getTime() <= Date.now()) {
    await supabaseRest('sessions', 'DELETE', {
      query: `token_hash=${eq(tokenHash)}`,
      prefer: 'return=minimal',
    }).catch(() => {});
    return null;
  }

  const users = await supabaseRest('users', 'GET', {
    query: `select=id,full_name,username,phone,role,branch_id,is_active&id=${eq(sess.user_id)}&limit=1`,
  });
  const user = users && users[0];
  if (!user || !user.is_active) return null;

  let branch_name = null;
  if (user.branch_id) {
    const branches = await supabaseRest('branches', 'GET', {
      query: `select=name&id=${eq(user.branch_id)}&limit=1`,
    });
    branch_name = branches?.[0]?.name || null;
  }

  return { ...user, branch_name, expires_at: sess.expires_at, token_hash: sess.token_hash };
}

async function destroySupabaseSession(req) {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);
  await supabaseRest('sessions', 'DELETE', {
    query: `token_hash=${eq(tokenHash)}`,
    prefer: 'return=minimal',
  }).catch(() => {});
}

async function fetchLookupMaps() {
  const [branches, courses, users, team, groups] = await Promise.all([
    supabaseRest('branches', 'GET', { query: 'select=id,name,address,phone&order=id.asc' }),
    supabaseRest('courses', 'GET', { query: 'select=*&order=id.asc' }),
    supabaseRest('users', 'GET', { query: 'select=id,full_name,username,role,branch_id,is_active,phone,created_at&order=id.asc' }),
    supabaseRest('team_and_interviews', 'GET', { query: 'select=*&order=id.desc' }),
    supabaseRest('groups_list', 'GET', { query: 'select=*&order=id.desc' }),
  ]);

  const branchMap = Object.fromEntries((branches || []).map((b) => [b.id, b]));
  const courseMap = Object.fromEntries((courses || []).map((c) => [c.id, c]));
  const userMap = Object.fromEntries((users || []).map((u) => [u.id, u]));
  const teamMap = Object.fromEntries((team || []).map((t) => [t.id, t]));
  const groupMap = Object.fromEntries((groups || []).map((g) => [g.id, g]));

  return { branches, courses, users, team, groups, branchMap, courseMap, userMap, teamMap, groupMap };
}

async function generateReceiptNumber() {
  const year = new Date().getFullYear();
  const rows = await supabaseRest('payments', 'GET', {
    query: `select=receipt_number&receipt_number=like.CHK-${year}-*&order=id.desc&limit=1`,
  });
  let nextNum = 1;
  if (rows && rows[0]?.receipt_number) {
    const parsed = Number(rows[0].receipt_number.split('-')[2]);
    if (Number.isInteger(parsed)) nextNum = parsed + 1;
  }
  return `CHK-${year}-${String(nextNum).padStart(4, '0')}`;
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  if (typeof req.body === 'string') {
    return req.body ? JSON.parse(req.body) : {};
  }
  return readJsonBody(req);
}

async function handleSupabaseApiRequest(req, res) {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;
  const method = req.method.toUpperCase();

  // Health check
  if (pathname === '/api/health' && method === 'GET') {
    const cfg = getSupabaseConfig();
    if (!cfg.enabled) {
      return sendJson(res, 200, { ok: true, mode: 'awaiting_supabase_env' });
    }
    try {
      await supabaseRest('branches', 'GET', { query: 'select=id&limit=1' });
      return sendJson(res, 200, { ok: true, mode: 'supabase_connected', bucket: cfg.bucket });
    } catch (err) {
      return sendError(res, 500, err.message);
    }
  }

  if (!isSupabaseEnabled()) {
    return sendError(res, 503, 'Supabase environment variables hali sozlanmagan.');
  }

  // ===== PUBLIC ROUTES =====
  if (pathname === '/api/public/overview' && method === 'GET') {
    const [maps, cards, students] = await Promise.all([
      fetchLookupMaps(),
      supabaseRest('site_cards', 'GET', { query: 'select=*&order=sort_order.asc,id.desc' }),
      supabaseRest('students', 'GET', { query: 'select=id,group_id,status' }),
    ]);

    const activeCourses = maps.courses.filter((c) => c.is_active);
    const activeStudentsPerGroup = {};
    for (const s of students) {
      if (s.group_id && s.status === 'active') {
        activeStudentsPerGroup[s.group_id] = (activeStudentsPerGroup[s.group_id] || 0) + 1;
      }
    }

    const enrichedCards = cards.map((c) => ({
      ...c,
      branch_name: maps.branchMap[c.branch_id]?.name || null,
    }));

    const enrichedTeam = maps.team.map((t) => ({
      id: t.id,
      type: t.type,
      full_name: t.full_name,
      role_title: t.role_title,
      bio: t.bio,
      video_url: t.video_url,
      photo_url: t.photo_url,
      branch_id: t.branch_id,
      branch_name: maps.branchMap[t.branch_id]?.name || null,
      created_at: t.created_at,
    }));

    const enrichedGroups = maps.groups
      .filter((g) => g.status === 'active' || g.status === 'planned')
      .map((g) => ({
        id: g.id,
        name: g.name,
        schedule: g.schedule,
        room: g.room,
        max_students: g.max_students,
        status: g.status,
        course_name: maps.courseMap[g.course_id]?.name || '',
        branch_name: maps.branchMap[g.branch_id]?.name || '',
        teacher_name: maps.teamMap[g.teacher_id]?.full_name || null,
        student_count: activeStudentsPerGroup[g.id] || 0,
      }));

    return sendJson(res, 200, {
      ok: true,
      branches: maps.branches,
      courses: activeCourses,
      siteCards: enrichedCards,
      teachers: enrichedTeam.filter((x) => x.type === 'teacher'),
      supportTeachers: enrichedTeam.filter((x) => x.type === 'support_teacher'),
      interviews: enrichedTeam.filter((x) => x.type === 'interview'),
      groups: enrichedGroups,
      stats: {
        students: students.filter((s) => s.status === 'active' || s.status === 'graduated').length,
        groups: enrichedGroups.length,
        teachers: enrichedTeam.filter((x) => x.type === 'teacher' || x.type === 'support_teacher').length,
        branches: maps.branches.length,
      },
    });
  }

  if (pathname === '/api/public/register' && method === 'POST') {
    const body = await readBody(req);
    const first_name = cleanText(body.first_name, 80);
    const last_name = cleanText(body.last_name, 80);
    const age = toInt(body.age);
    const phone = cleanText(body.phone, 40);
    const branch_id = toInt(body.branch_id);
    const course_id = toInt(body.course_id);
    const notes = cleanText(body.notes, 300);

    if (!first_name || !last_name) return sendError(res, 400, 'Ism va familyani kiritish majburiy');
    if (!age || age < 6 || age > 100) return sendError(res, 400, 'Yoshingizni to‘g‘ri kiriting (6 dan 100 gacha)');
    if (!phone || phone.length < 7) return sendError(res, 400, 'Telefon raqamingizni to‘g‘ri kiriting');

    const inserted = await supabaseRest('students', 'POST', {
      body: {
        first_name,
        last_name,
        age,
        phone,
        branch_id: branch_id || null,
        course_id: course_id || null,
        group_id: null,
        status: 'lead',
        notes: notes || 'Sayt orqali ariza qoldirdi',
        registered_by: null,
        created_at: new Date().toISOString(),
      },
    });

    return sendJson(res, 201, {
      ok: true,
      message: 'Arizangiz qabul qilindi! Tez orada bog‘lanamiz.',
      student_id: inserted?.[0]?.id,
    });
  }

  // ===== AUTH =====
  const currentUser = await getSupabaseSessionUser(req);

  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await readBody(req);
    const login = cleanText(body.username || body.login, 80).toLowerCase();
    const password = String(body.password || '');
    const rememberMe = Boolean(body.rememberMe);

    if (!login || !password) return sendError(res, 400, 'Login va parolni kiriting');

    const users = await supabaseRest('users', 'GET', {
      query: `select=id,full_name,username,phone,password_hash,role,branch_id,is_active&or=(username.ilike.${encodeURIComponent(login)},phone.eq.${encodeURIComponent(body.username || body.login)})&limit=1`,
    });
    const userRow = users && users[0];

    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      return sendError(res, 401, 'Login yoki parol noto‘g‘ri');
    }
    if (!userRow.is_active) {
      return sendError(res, 403, 'Bu akkaunt bloklangan. SuperAdmin bilan bog‘laning');
    }

    let branch_name = null;
    if (userRow.branch_id) {
      const b = await supabaseRest('branches', 'GET', { query: `select=name&id=${eq(userRow.branch_id)}&limit=1` });
      branch_name = b?.[0]?.name || null;
    }

    const session = await createSupabaseSession(userRow.id, rememberMe);
    return sendJson(
      res,
      200,
      {
        ok: true,
        message: 'Muvaffaqiyatli kirdingiz',
        rememberMe,
        user: serializeUser({ ...userRow, branch_name, expires_at: session.expiresAt }),
      },
      { 'Set-Cookie': session.cookie }
    );
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    await destroySupabaseSession(req);
    return sendJson(res, 200, { ok: true, message: 'Tizimdan chiqdingiz' }, { 'Set-Cookie': clearSessionCookie() });
  }

  if (pathname === '/api/auth/me' && method === 'GET') {
    if (!currentUser) return sendError(res, 401, 'Tizimga kirmagansiz');
    return sendJson(res, 200, { ok: true, user: serializeUser(currentUser) });
  }

  // Remaining routes require authentication
  if (!currentUser) {
    return sendError(res, 401, 'Avval tizimga kiring (session topilmadi yoki muddati tugagan)');
  }

  if (pathname === '/api/auth/sessions' && method === 'GET') {
    const nowIso = new Date().toISOString();
    const filter =
      currentUser.role === 'superadmin'
        ? `expires_at=gt.${encodeURIComponent(nowIso)}`
        : `user_id=${eq(currentUser.id)}&expires_at=gt.${encodeURIComponent(nowIso)}`;

    const [sessions, users] = await Promise.all([
      supabaseRest('sessions', 'GET', { query: `select=token_hash,user_id,created_at,expires_at&${filter}&order=created_at.desc` }),
      supabaseRest('users', 'GET', { query: 'select=id,full_name,username,role' }),
    ]);
    const userMap = Object.fromEntries((users || []).map((u) => [u.id, u]));

    return sendJson(res, 200, {
      ok: true,
      sessions: sessions.map((s) => ({
        token_preview: `${String(s.token_hash).slice(0, 10)}...`,
        created_at: s.created_at,
        expires_at: s.expires_at,
        full_name: userMap[s.user_id]?.full_name || '—',
        username: userMap[s.user_id]?.username || '—',
        role: userMap[s.user_id]?.role || '—',
      })),
    });
  }

  // ===== UPLOAD (Supabase Storage) =====
  if (pathname === '/api/upload' && method === 'POST') {
    const body = await readBody(req);
    try {
      const uploaded = await saveBase64Upload(body.dataUrl, body.filename);
      return sendJson(res, 201, { ok: true, ...uploaded });
    } catch (err) {
      return sendError(res, 400, err.message);
    }
  }

  // ===== DASHBOARD =====
  if (pathname === '/api/dashboard' && method === 'GET') {
    const [maps, students, cards, payments] = await Promise.all([
      fetchLookupMaps(),
      supabaseRest('students', 'GET', { query: 'select=id,first_name,last_name,phone,status' }),
      supabaseRest('site_cards', 'GET', { query: 'select=id,branch_id' }),
      supabaseRest('payments', 'GET', { query: 'select=id,receipt_number,student_id,amount,method,paid_at,status,cashier_id&order=id.desc' }),
    ]);

    const todayPrefix = formatDateTimeUz().slice(0, 10);
    const canSeeRevenue = ['superadmin', 'registrator', 'kassir'].includes(currentUser.role);
    const studentMap = Object.fromEntries((students || []).map((s) => [s.id, s]));

    const revenue = canSeeRevenue
      ? payments.reduce(
          (acc, p) => {
            if (p.status === 'confirmed') {
              acc.total_revenue += p.amount;
              acc.total_payments += 1;
              if (p.method === 'naqt') acc.cash_total += p.amount;
              if (p.method === 'karta') acc.card_total += p.amount;
              if (String(p.paid_at).startsWith(todayPrefix)) acc.today_revenue += p.amount;
            }
            return acc;
          },
          { total_revenue: 0, cash_total: 0, card_total: 0, today_revenue: 0, total_payments: 0 }
        )
      : null;

    const recentPayments = canSeeRevenue
      ? payments.slice(0, 6).map((p) => ({
          id: p.id,
          receipt_number: p.receipt_number,
          amount: p.amount,
          method: p.method,
          paid_at: p.paid_at,
          status: p.status,
          student_name: studentMap[p.student_id]
            ? `${studentMap[p.student_id].first_name} ${studentMap[p.student_id].last_name}`
            : '—',
          student_phone: studentMap[p.student_id]?.phone || '',
          cashier_name: maps.userMap[p.cashier_id]?.full_name || null,
        }))
      : [];

    return sendJson(res, 200, {
      ok: true,
      stats: {
        totalStudents: students.length,
        activeStudents: students.filter((s) => s.status === 'active').length,
        leadStudents: students.filter((s) => s.status === 'lead').length,
        totalGroups: maps.groups.length,
        totalUsers: maps.users.length,
        totalBranches: maps.branches.length,
        totalTeam: maps.team.length,
        totalCards:
          currentUser.role === 'menejer'
            ? cards.filter((c) => c.branch_id === currentUser.branch_id).length
            : cards.length,
        revenue,
      },
      recentPayments,
    });
  }

  // ===== BRANCHES =====
  if (pathname === '/api/branches' && method === 'GET') {
    const [maps, students] = await Promise.all([
      fetchLookupMaps(),
      supabaseRest('students', 'GET', { query: 'select=id,branch_id' }),
    ]);
    return sendJson(res, 200, {
      ok: true,
      branches: maps.branches.map((b) => ({
        ...b,
        staff_count: maps.users.filter((u) => u.branch_id === b.id).length,
        group_count: maps.groups.filter((g) => g.branch_id === b.id).length,
        student_count: students.filter((s) => s.branch_id === b.id).length,
      })),
    });
  }

  if (pathname === '/api/branches' && method === 'POST') {
    if (currentUser.role !== 'superadmin') return sendError(res, 403, 'Faqat SuperAdmin filial qo‘sha oladi');
    const body = await readBody(req);
    const name = cleanText(body.name, 100);
    if (!name) return sendError(res, 400, 'Filial nomini kiriting');
    try {
      const rows = await supabaseRest('branches', 'POST', {
        body: { name, address: cleanText(body.address, 200), phone: cleanText(body.phone, 40), created_at: new Date().toISOString() },
      });
      return sendJson(res, 201, { ok: true, id: rows?.[0]?.id, message: 'Filial qo‘shildi' });
    } catch {
      return sendError(res, 409, 'Bunday nomdagi filial allaqachon mavjud');
    }
  }

  const branchMatch = pathname.match(/^\/api\/branches\/(\d+)$/);
  if (branchMatch && method === 'DELETE') {
    if (currentUser.role !== 'superadmin') return sendError(res, 403, 'Faqat SuperAdmin filialni o‘chira oladi');
    try {
      await supabaseRest('branches', 'DELETE', { query: `id=${eq(branchMatch[1])}` });
      return sendJson(res, 200, { ok: true, message: 'Filial o‘chirildi' });
    } catch {
      return sendError(res, 409, 'Bu filialda faol guruhlar mavjud');
    }
  }

  // ===== USERS (SUPERADMIN ONLY) =====
  if (pathname === '/api/users' && method === 'GET') {
    if (currentUser.role !== 'superadmin') return sendError(res, 403, 'Faqat SuperAdmin uchun');
    const maps = await fetchLookupMaps();
    return sendJson(res, 200, {
      ok: true,
      users: maps.users.map((u) => ({
        ...u,
        branch_name: maps.branchMap[u.branch_id]?.name || null,
        role_label: ROLE_LABELS[u.role] || u.role,
      })),
    });
  }

  if (pathname === '/api/users' && method === 'POST') {
    if (currentUser.role !== 'superadmin') return sendError(res, 403, 'Faqat SuperAdmin xodim qo‘sha oladi');
    const body = await readBody(req);
    const full_name = cleanText(body.full_name, 100);
    const username = cleanText(body.username, 60).toLowerCase();
    const password = String(body.password || '');
    const role = cleanText(body.role, 30);
    const branch_id = toInt(body.branch_id);

    if (!full_name || !username || !password) return sendError(res, 400, 'Ism-familya, login va parol majburiy');
    if (password.length < 6) return sendError(res, 400, 'Parol kamida 6 ta belgidan iborat bo‘lsin');
    if (!ALL_ROLES.includes(role)) return sendError(res, 400, 'Noto‘g‘ri rol');
    if (role === 'menejer' && !branch_id) return sendError(res, 400, 'Menejer uchun filial tanlash majburiy!');

    try {
      const rows = await supabaseRest('users', 'POST', {
        body: {
          full_name,
          username,
          phone: cleanText(body.phone, 40),
          password_hash: hashPassword(password),
          role,
          branch_id: branch_id || null,
          is_active: true,
          created_at: new Date().toISOString(),
        },
      });
      return sendJson(res, 201, { ok: true, id: rows?.[0]?.id, message: `${ROLE_LABELS[role]} muvaffaqiyatli qo‘shildi` });
    } catch {
      return sendError(res, 409, 'Bu login allaqachon band');
    }
  }

  const userMatch = pathname.match(/^\/api\/users\/(\d+)$/);
  if (userMatch && method === 'PUT') {
    if (currentUser.role !== 'superadmin') return sendError(res, 403, 'Faqat SuperAdmin');
    const id = Number(userMatch[1]);
    const body = await readBody(req);
    const role = body.role ? cleanText(body.role, 30) : undefined;
    if (role && !ALL_ROLES.includes(role)) return sendError(res, 400, 'Noto‘g‘ri rol');
    if (role === 'menejer' && !toInt(body.branch_id)) return sendError(res, 400, 'Menejer uchun filial majburiy');
    if (id === currentUser.id && body.is_active === false) return sendError(res, 400, 'O‘zingizni bloklay olmaysiz');

    const patch = {};
    if (body.full_name !== undefined) patch.full_name = cleanText(body.full_name, 100);
    if (body.phone !== undefined) patch.phone = cleanText(body.phone, 40);
    if (role !== undefined) patch.role = role;
    if (body.branch_id !== undefined) patch.branch_id = toInt(body.branch_id) || null;
    if (body.is_active !== undefined) patch.is_active = Boolean(body.is_active);
    if (body.password && String(body.password).length >= 6) patch.password_hash = hashPassword(String(body.password));

    await supabaseRest('users', 'PATCH', { query: `id=${eq(id)}`, body: patch });
    if (patch.is_active === false) {
      await supabaseRest('sessions', 'DELETE', { query: `user_id=${eq(id)}`, prefer: 'return=minimal' }).catch(() => {});
    }
    return sendJson(res, 200, { ok: true, message: 'Xodim ma‘lumotlari yangilandi' });
  }

  if (userMatch && method === 'DELETE') {
    if (currentUser.role !== 'superadmin') return sendError(res, 403, 'Faqat SuperAdmin');
    const id = Number(userMatch[1]);
    if (id === currentUser.id) return sendError(res, 400, 'O‘zingizni o‘chira olmaysiz');
    await supabaseRest('users', 'DELETE', { query: `id=${eq(id)}` });
    return sendJson(res, 200, { ok: true, message: 'Xodim o‘chirildi' });
  }

  // ===== SITE CARDS =====
  if (pathname === '/api/cards' && method === 'GET') {
    if (!['superadmin', 'admin', 'menejer'].includes(currentUser.role)) return sendError(res, 403, 'Huquqingiz yo‘q');
    const filter = currentUser.role === 'menejer' ? `&branch_id=${eq(currentUser.branch_id)}` : '';
    const [cards, maps] = await Promise.all([
      supabaseRest('site_cards', 'GET', { query: `select=*${filter}&order=sort_order.asc,id.desc` }),
      fetchLookupMaps(),
    ]);
    return sendJson(res, 200, {
      ok: true,
      cards: cards.map((c) => ({
        ...c,
        branch_name: maps.branchMap[c.branch_id]?.name || null,
        creator_name: maps.userMap[c.created_by]?.full_name || null,
        creator_role: maps.userMap[c.created_by]?.role || null,
      })),
    });
  }

  if (pathname === '/api/cards' && method === 'POST') {
    if (!['superadmin', 'admin', 'menejer'].includes(currentUser.role)) return sendError(res, 403, 'Huquqingiz yo‘q');
    const body = await readBody(req);
    const section = cleanText(body.section, 40) || 'features';
    const title = cleanText(body.title, 140);
    const image_url = cleanText(body.image_url, 400);
    const link_url = cleanText(body.link_url, 300);
    let branch_id = toInt(body.branch_id);

    if (!title) return sendError(res, 400, 'Karta sarlavhasini kiriting');
    if (!VALID_SECTIONS.includes(section)) return sendError(res, 400, 'Noto‘g‘ri sayt bo‘limi');
    if (!isValidUrlOrPath(image_url) || !isValidUrlOrPath(link_url)) return sendError(res, 400, 'URL noto‘g‘ri');

    if (currentUser.role === 'menejer') {
      if (!currentUser.branch_id) return sendError(res, 403, 'Sizga filial biriktirilmagan');
      if (branch_id && branch_id !== currentUser.branch_id) return sendError(res, 403, 'Menejer faqat o‘z filialiga karta yuklay oladi!');
      branch_id = currentUser.branch_id;
    }

    const rows = await supabaseRest('site_cards', 'POST', {
      body: {
        section,
        title,
        subtitle: cleanText(body.subtitle, 350),
        badge: cleanText(body.badge, 40),
        image_url,
        link_url,
        branch_id: branch_id || null,
        sort_order: toInt(body.sort_order, 0),
        created_by: currentUser.id,
        created_at: new Date().toISOString(),
      },
    });
    return sendJson(res, 201, { ok: true, id: rows?.[0]?.id, message: 'Karta muvaffaqiyatli yuklandi' });
  }

  const cardMatch = pathname.match(/^\/api\/cards\/(\d+)$/);
  if (cardMatch && (method === 'PUT' || method === 'DELETE')) {
    if (!['superadmin', 'admin', 'menejer'].includes(currentUser.role)) return sendError(res, 403, 'Huquqingiz yo‘q');
    const id = Number(cardMatch[1]);
    const rows = await supabaseRest('site_cards', 'GET', { query: `select=*&id=${eq(id)}&limit=1` });
    const existing = rows && rows[0];
    if (!existing) return sendError(res, 404, 'Karta topilmadi');
    if (currentUser.role === 'menejer' && existing.branch_id !== currentUser.branch_id) {
      return sendError(res, 403, 'Siz faqat o‘z filialingiz kartalarini boshqara olasiz!');
    }
    if (method === 'DELETE') {
      await supabaseRest('site_cards', 'DELETE', { query: `id=${eq(id)}` });
      return sendJson(res, 200, { ok: true, message: 'Karta o‘chirildi' });
    }
    const body = await readBody(req);
    const patch = {
      section: body.section ? cleanText(body.section, 40) : existing.section,
      title: body.title !== undefined ? cleanText(body.title, 140) : existing.title,
      subtitle: body.subtitle !== undefined ? cleanText(body.subtitle, 350) : existing.subtitle,
      badge: body.badge !== undefined ? cleanText(body.badge, 40) : existing.badge,
      image_url: body.image_url !== undefined ? cleanText(body.image_url, 400) : existing.image_url,
      link_url: body.link_url !== undefined ? cleanText(body.link_url, 300) : existing.link_url,
      sort_order: body.sort_order !== undefined ? toInt(body.sort_order, 0) : existing.sort_order,
      branch_id: currentUser.role === 'menejer' ? currentUser.branch_id : body.branch_id !== undefined ? toInt(body.branch_id) : existing.branch_id,
    };
    await supabaseRest('site_cards', 'PATCH', { query: `id=${eq(id)}`, body: patch });
    return sendJson(res, 200, { ok: true, message: 'Karta yangilandi' });
  }

  // ===== TEAM & INTERVIEWS =====
  if (pathname === '/api/team' && method === 'GET') {
    const typeFilter = urlObj.searchParams.get('type');
    const maps = await fetchLookupMaps();
    const list = typeFilter && VALID_TEAM_TYPES.includes(typeFilter) ? maps.team.filter((t) => t.type === typeFilter) : maps.team;
    return sendJson(res, 200, {
      ok: true,
      items: list.map((t) => ({
        ...t,
        branch_name: maps.branchMap[t.branch_id]?.name || null,
        creator_name: maps.userMap[t.created_by]?.full_name || null,
        creator_role: maps.userMap[t.created_by]?.role || null,
      })),
    });
  }

  if (pathname === '/api/team' && method === 'POST') {
    if (!['superadmin', 'admin'].includes(currentUser.role)) return sendError(res, 403, 'Faqat Admin va SuperAdmin uchun');
    const body = await readBody(req);
    const type = cleanText(body.type, 30);
    const full_name = cleanText(body.full_name, 140);
    if (!VALID_TEAM_TYPES.includes(type) || !full_name) return sendError(res, 400, 'Turi va nomi majburiy');

    const rows = await supabaseRest('team_and_interviews', 'POST', {
      body: {
        type,
        full_name,
        role_title: cleanText(body.role_title, 120),
        bio: cleanText(body.bio, 500),
        video_url: cleanText(body.video_url, 300),
        photo_url: cleanText(body.photo_url, 400),
        branch_id: toInt(body.branch_id) || null,
        created_by: currentUser.id,
        created_at: new Date().toISOString(),
      },
    });
    return sendJson(res, 201, { ok: true, id: rows?.[0]?.id, message: 'Muvaffaqiyatli yuklandi (SuperAdmindan ham ko‘rinadi)' });
  }

  const teamMatch = pathname.match(/^\/api\/team\/(\d+)$/);
  if (teamMatch && (method === 'PUT' || method === 'DELETE')) {
    if (!['superadmin', 'admin'].includes(currentUser.role)) return sendError(res, 403, 'Faqat Admin va SuperAdmin');
    const id = Number(teamMatch[1]);
    if (method === 'DELETE') {
      await supabaseRest('team_and_interviews', 'DELETE', { query: `id=${eq(id)}` });
      return sendJson(res, 200, { ok: true, message: 'O‘chirildi' });
    }
    const body = await readBody(req);
    const patch = {};
    if (body.full_name !== undefined) patch.full_name = cleanText(body.full_name, 140);
    if (body.role_title !== undefined) patch.role_title = cleanText(body.role_title, 120);
    if (body.bio !== undefined) patch.bio = cleanText(body.bio, 500);
    if (body.video_url !== undefined) patch.video_url = cleanText(body.video_url, 300);
    if (body.photo_url !== undefined) patch.photo_url = cleanText(body.photo_url, 400);
    if (body.branch_id !== undefined) patch.branch_id = toInt(body.branch_id) || null;
    await supabaseRest('team_and_interviews', 'PATCH', { query: `id=${eq(id)}`, body: patch });
    return sendJson(res, 200, { ok: true, message: 'Yangilandi' });
  }

  // ===== COURSES =====
  if (pathname === '/api/courses' && method === 'GET') {
    const [maps, students] = await Promise.all([
      fetchLookupMaps(),
      supabaseRest('students', 'GET', { query: 'select=id,course_id' }),
    ]);
    return sendJson(res, 200, {
      ok: true,
      courses: maps.courses.map((c) => ({
        ...c,
        updated_by_name: maps.userMap[c.updated_by]?.full_name || null,
        group_count: maps.groups.filter((g) => g.course_id === c.id).length,
        student_count: students.filter((s) => s.course_id === c.id).length,
      })),
    });
  }

  if (pathname === '/api/courses' && method === 'POST') {
    if (!['superadmin', 'registrator'].includes(currentUser.role)) return sendError(res, 403, 'Faqat Registrator va SuperAdmin');
    const body = await readBody(req);
    const name = cleanText(body.name, 120);
    const monthly_price = toInt(body.monthly_price);
    if (!name || monthly_price === null || monthly_price < 0) return sendError(res, 400, 'Kurs nomi va narxini kiriting');
    const rows = await supabaseRest('courses', 'POST', {
      body: {
        name,
        description: cleanText(body.description, 400),
        monthly_price,
        duration_months: toInt(body.duration_months, 6),
        level: cleanText(body.level, 50) || 'Boshlang‘ich',
        is_active: true,
        updated_by: currentUser.id,
        updated_at: new Date().toISOString(),
      },
    });
    return sendJson(res, 201, { ok: true, id: rows?.[0]?.id, message: 'Kurs qo‘shildi' });
  }

  const courseMatch = pathname.match(/^\/api\/courses\/(\d+)$/);
  if (courseMatch && (method === 'PUT' || method === 'DELETE')) {
    if (!['superadmin', 'registrator'].includes(currentUser.role)) return sendError(res, 403, 'Faqat Registrator va SuperAdmin');
    const id = Number(courseMatch[1]);
    if (method === 'DELETE') {
      try {
        await supabaseRest('courses', 'DELETE', { query: `id=${eq(id)}` });
        return sendJson(res, 200, { ok: true, message: 'Kurs o‘chirildi' });
      } catch {
        return sendError(res, 409, 'Bu kursga bog‘langan guruhlar bor');
      }
    }
    const body = await readBody(req);
    const patch = { updated_by: currentUser.id, updated_at: new Date().toISOString() };
    if (body.name !== undefined) patch.name = cleanText(body.name, 120);
    if (body.description !== undefined) patch.description = cleanText(body.description, 400);
    if (body.monthly_price !== undefined) {
      const p = toInt(body.monthly_price);
      if (p === null || p < 0) return sendError(res, 400, 'Narx manfiy bo‘lishi mumkin emas');
      patch.monthly_price = p;
    }
    if (body.duration_months !== undefined) patch.duration_months = toInt(body.duration_months, 6);
    if (body.level !== undefined) patch.level = cleanText(body.level, 50);
    if (body.is_active !== undefined) patch.is_active = Boolean(body.is_active);
    await supabaseRest('courses', 'PATCH', { query: `id=${eq(id)}`, body: patch });
    return sendJson(res, 200, { ok: true, message: 'Kurs va narx yangilandi' });
  }

  // ===== GROUPS =====
  if (pathname === '/api/groups' && method === 'GET') {
    const [maps, students] = await Promise.all([
      fetchLookupMaps(),
      supabaseRest('students', 'GET', { query: 'select=id,group_id' }),
    ]);
    return sendJson(res, 200, {
      ok: true,
      groups: maps.groups.map((g) => ({
        ...g,
        course_name: maps.courseMap[g.course_id]?.name || '',
        monthly_price: maps.courseMap[g.course_id]?.monthly_price || 0,
        branch_name: maps.branchMap[g.branch_id]?.name || '',
        teacher_name: maps.teamMap[g.teacher_id]?.full_name || null,
        support_teacher_name: maps.teamMap[g.support_teacher_id]?.full_name || null,
        creator_name: maps.userMap[g.created_by]?.full_name || null,
        student_count: students.filter((s) => s.group_id === g.id).length,
      })),
    });
  }

  if (pathname === '/api/groups' && method === 'POST') {
    if (!['superadmin', 'admin'].includes(currentUser.role)) return sendError(res, 403, 'Faqat Admin va SuperAdmin');
    const body = await readBody(req);
    const name = cleanText(body.name, 100);
    const course_id = toInt(body.course_id);
    const branch_id = toInt(body.branch_id);
    if (!name || !course_id || !branch_id) return sendError(res, 400, 'Guruh nomi, kurs va filial majburiy');
    const rows = await supabaseRest('groups_list', 'POST', {
      body: {
        name,
        course_id,
        branch_id,
        teacher_id: toInt(body.teacher_id) || null,
        support_teacher_id: toInt(body.support_teacher_id) || null,
        schedule: cleanText(body.schedule, 100),
        room: cleanText(body.room, 40),
        max_students: toInt(body.max_students, 18),
        status: ['active', 'planned', 'completed'].includes(body.status) ? body.status : 'active',
        created_by: currentUser.id,
        created_at: new Date().toISOString(),
      },
    });
    return sendJson(res, 201, { ok: true, id: rows?.[0]?.id, message: 'Yangi guruh ochildi' });
  }

  const groupMatch = pathname.match(/^\/api\/groups\/(\d+)$/);
  if (groupMatch && (method === 'PUT' || method === 'DELETE')) {
    if (!['superadmin', 'admin'].includes(currentUser.role)) return sendError(res, 403, 'Faqat Admin va SuperAdmin');
    const id = Number(groupMatch[1]);
    if (method === 'DELETE') {
      await supabaseRest('groups_list', 'DELETE', { query: `id=${eq(id)}` });
      return sendJson(res, 200, { ok: true, message: 'Guruh o‘chirildi' });
    }
    const body = await readBody(req);
    const patch = {};
    if (body.name !== undefined) patch.name = cleanText(body.name, 100);
    if (body.course_id !== undefined) patch.course_id = toInt(body.course_id);
    if (body.branch_id !== undefined) patch.branch_id = toInt(body.branch_id);
    if (body.teacher_id !== undefined) patch.teacher_id = toInt(body.teacher_id) || null;
    if (body.support_teacher_id !== undefined) patch.support_teacher_id = toInt(body.support_teacher_id) || null;
    if (body.schedule !== undefined) patch.schedule = cleanText(body.schedule, 100);
    if (body.room !== undefined) patch.room = cleanText(body.room, 40);
    if (body.max_students !== undefined) patch.max_students = toInt(body.max_students, 18);
    if (['active', 'planned', 'completed'].includes(body.status)) patch.status = body.status;
    await supabaseRest('groups_list', 'PATCH', { query: `id=${eq(id)}`, body: patch });
    return sendJson(res, 200, { ok: true, message: 'Guruh yangilandi' });
  }

  // ===== STUDENTS =====
  if (pathname === '/api/students' && method === 'GET') {
    if (!['superadmin', 'admin', 'registrator', 'kassir'].includes(currentUser.role)) return sendError(res, 403, 'Huquqingiz yo‘q');
    const search = cleanText(urlObj.searchParams.get('search') || '', 80).toLowerCase();
    const statusFilter = cleanText(urlObj.searchParams.get('status') || '', 20);
    const groupId = toInt(urlObj.searchParams.get('group_id'));

    const [maps, students, payments] = await Promise.all([
      fetchLookupMaps(),
      supabaseRest('students', 'GET', { query: 'select=*&order=id.desc' }),
      supabaseRest('payments', 'GET', { query: 'select=student_id,amount,status' }),
    ]);

    const paidMap = {};
    const cntMap = {};
    for (const p of payments) {
      if (p.status === 'confirmed') {
        paidMap[p.student_id] = (paidMap[p.student_id] || 0) + p.amount;
        cntMap[p.student_id] = (cntMap[p.student_id] || 0) + 1;
      }
    }

    const filtered = students
      .filter((s) => {
        if (search && !`${s.first_name} ${s.last_name}`.toLowerCase().includes(search) && !String(s.phone || '').toLowerCase().includes(search)) return false;
        if (groupId && s.group_id !== groupId) return false;
        if (['lead', 'active', 'paused', 'graduated'].includes(statusFilter) && s.status !== statusFilter) return false;
        return true;
      })
      .map((s) => ({
        ...s,
        branch_name: maps.branchMap[s.branch_id]?.name || null,
        course_name: maps.courseMap[s.course_id]?.name || null,
        course_price: maps.courseMap[s.course_id]?.monthly_price || 0,
        group_name: maps.groupMap[s.group_id]?.name || null,
        registered_by_name: maps.userMap[s.registered_by]?.full_name || null,
        total_paid: paidMap[s.id] || 0,
        payment_count: cntMap[s.id] || 0,
      }));

    return sendJson(res, 200, { ok: true, students: filtered });
  }

  const studentDetailMatch = pathname.match(/^\/api\/students\/(\d+)$/);
  if (studentDetailMatch && method === 'GET') {
    if (!['superadmin', 'admin', 'registrator', 'kassir'].includes(currentUser.role)) return sendError(res, 403, 'Huquqingiz yo‘q');
    const id = Number(studentDetailMatch[1]);
    const [maps, rows, payments] = await Promise.all([
      fetchLookupMaps(),
      supabaseRest('students', 'GET', { query: `select=*&id=${eq(id)}&limit=1` }),
      supabaseRest('payments', 'GET', { query: `select=*&student_id=${eq(id)}&order=id.desc` }),
    ]);
    const s = rows && rows[0];
    if (!s) return sendError(res, 404, 'O‘quvchi topilmadi');
    return sendJson(res, 200, {
      ok: true,
      student: {
        ...s,
        branch_name: maps.branchMap[s.branch_id]?.name || null,
        course_name: maps.courseMap[s.course_id]?.name || null,
        course_price: maps.courseMap[s.course_id]?.monthly_price || 0,
        group_name: maps.groupMap[s.group_id]?.name || null,
        registered_by_name: maps.userMap[s.registered_by]?.full_name || null,
      },
      payments: payments.map((p) => ({
        ...p,
        cashier_name: maps.userMap[p.cashier_id]?.full_name || null,
      })),
    });
  }

  if (pathname === '/api/students' && method === 'POST') {
    if (!['superadmin', 'registrator'].includes(currentUser.role)) return sendError(res, 403, 'Faqat Registrator va SuperAdmin');
    const body = await readBody(req);
    const first_name = cleanText(body.first_name, 80);
    const last_name = cleanText(body.last_name, 80);
    const age = toInt(body.age);
    const phone = cleanText(body.phone, 40);
    if (!first_name || !last_name || !phone) return sendError(res, 400, 'Ism, familya va telefon majburiy');
    if (!age || age < 6 || age > 100) return sendError(res, 400, 'Yoshi 6 dan 100 gacha bo‘lsin');
    const rows = await supabaseRest('students', 'POST', {
      body: {
        first_name,
        last_name,
        age,
        phone,
        branch_id: toInt(body.branch_id) || null,
        course_id: toInt(body.course_id) || null,
        group_id: toInt(body.group_id) || null,
        status: ['lead', 'active', 'paused', 'graduated'].includes(body.status) ? body.status : 'active',
        notes: cleanText(body.notes, 300),
        registered_by: currentUser.id,
        created_at: new Date().toISOString(),
      },
    });
    return sendJson(res, 201, { ok: true, id: rows?.[0]?.id, message: 'O‘quvchi ro‘yxatdan o‘tkazildi' });
  }

  if (studentDetailMatch && (method === 'PUT' || method === 'DELETE')) {
    if (!['superadmin', 'registrator'].includes(currentUser.role)) return sendError(res, 403, 'Faqat Registrator va SuperAdmin');
    const id = Number(studentDetailMatch[1]);
    if (method === 'DELETE') {
      try {
        await supabaseRest('students', 'DELETE', { query: `id=${eq(id)}` });
        return sendJson(res, 200, { ok: true, message: 'O‘quvchi o‘chirildi' });
      } catch {
        return sendError(res, 409, 'Bu o‘quvchining to‘lov tarixi bor');
      }
    }
    const body = await readBody(req);
    const patch = {};
    if (body.first_name !== undefined) patch.first_name = cleanText(body.first_name, 80);
    if (body.last_name !== undefined) patch.last_name = cleanText(body.last_name, 80);
    if (body.age !== undefined) patch.age = toInt(body.age);
    if (body.phone !== undefined) patch.phone = cleanText(body.phone, 40);
    if (body.branch_id !== undefined) patch.branch_id = toInt(body.branch_id) || null;
    if (body.course_id !== undefined) patch.course_id = toInt(body.course_id) || null;
    if (body.group_id !== undefined) patch.group_id = toInt(body.group_id) || null;
    if (['lead', 'active', 'paused', 'graduated'].includes(body.status)) patch.status = body.status;
    if (body.notes !== undefined) patch.notes = cleanText(body.notes, 300);
    await supabaseRest('students', 'PATCH', { query: `id=${eq(id)}`, body: patch });
    return sendJson(res, 200, { ok: true, message: 'O‘quvchi yangilandi' });
  }

  // ===== PAYMENTS =====
  if (pathname === '/api/payments' && method === 'GET') {
    if (!['superadmin', 'registrator', 'kassir'].includes(currentUser.role)) return sendError(res, 403, 'Huquqingiz yo‘q');
    const search = cleanText(urlObj.searchParams.get('search') || '', 80).toLowerCase();
    const methodFilter = cleanText(urlObj.searchParams.get('method') || '', 20);
    const studentId = toInt(urlObj.searchParams.get('student_id'));

    const [maps, payments, students] = await Promise.all([
      fetchLookupMaps(),
      supabaseRest('payments', 'GET', { query: 'select=*&order=id.desc' }),
      supabaseRest('students', 'GET', { query: 'select=id,first_name,last_name,phone,age,course_id,group_id,branch_id' }),
    ]);
    const studentMap = Object.fromEntries((students || []).map((s) => [s.id, s]));

    const enriched = payments
      .map((p) => {
        const s = studentMap[p.student_id] || {};
        return {
          ...p,
          first_name: s.first_name || '',
          last_name: s.last_name || '',
          student_phone: s.phone || '',
          student_age: s.age || null,
          course_name: maps.courseMap[s.course_id]?.name || null,
          group_name: maps.groupMap[s.group_id]?.name || null,
          branch_name: maps.branchMap[s.branch_id]?.name || null,
          cashier_name: maps.userMap[p.cashier_id]?.full_name || null,
          cashier_role: maps.userMap[p.cashier_id]?.role || null,
        };
      })
      .filter((p) => {
        if (methodFilter && p.method !== methodFilter) return false;
        if (studentId && p.student_id !== studentId) return false;
        if (
          search &&
          !p.receipt_number.toLowerCase().includes(search) &&
          !`${p.first_name} ${p.last_name}`.toLowerCase().includes(search) &&
          !p.student_phone.toLowerCase().includes(search)
        ) {
          return false;
        }
        return true;
      });

    const summary = enriched.reduce(
      (acc, p) => {
        if (p.status === 'confirmed') {
          acc.total += p.amount;
          acc.count += 1;
          if (p.method === 'naqt') acc.cash += p.amount;
          if (p.method === 'karta') acc.card += p.amount;
        }
        return acc;
      },
      { total: 0, cash: 0, card: 0, count: 0 }
    );

    return sendJson(res, 200, { ok: true, payments: enriched, summary });
  }

  if (pathname === '/api/payments' && method === 'POST') {
    if (!['superadmin', 'registrator', 'kassir'].includes(currentUser.role)) return sendError(res, 403, 'Huquqingiz yo‘q');
    const body = await readBody(req);
    const student_id = toInt(body.student_id);
    const amount = toInt(body.amount);
    const payMethod = cleanText(body.method, 20).toLowerCase();
    const receipt_file_url = cleanText(body.receipt_file_url, 400);

    if (!student_id) return sendError(res, 400, 'O‘quvchini tanlang');
    if (!amount || amount <= 0) return sendError(res, 400, 'To‘lov summasini to‘g‘ri kiriting');
    if (payMethod !== 'naqt' && payMethod !== 'karta') return sendError(res, 400, 'Faqat "naqt" yoki "karta"');
    if (!isValidUrlOrPath(receipt_file_url)) return sendError(res, 400, 'Chek fayli manzili noto‘g‘ri');

    const stRows = await supabaseRest('students', 'GET', { query: `select=id,status&id=${eq(student_id)}&limit=1` });
    const student = stRows?.[0];
    if (!student) return sendError(res, 404, 'O‘quvchi topilmadi');

    const receipt_number = await generateReceiptNumber();
    const paid_at = formatDateTimeUz(new Date());
    const payment_month = cleanText(body.payment_month, 20) || paid_at.slice(0, 7);

    const rows = await supabaseRest('payments', 'POST', {
      body: {
        receipt_number,
        student_id,
        amount,
        method: payMethod,
        payment_month,
        paid_at,
        notes: cleanText(body.notes, 350),
        receipt_file_url,
        status: 'confirmed',
        cashier_id: currentUser.id,
        created_at: new Date().toISOString(),
      },
    });

    if (student.status === 'lead') {
      await supabaseRest('students', 'PATCH', { query: `id=${eq(student_id)}`, body: { status: 'active' } }).catch(() => {});
    }

    return sendJson(res, 201, {
      ok: true,
      message: `To‘lov tasdiqlandi! Chek: ${receipt_number}`,
      payment: rows?.[0],
    });
  }

  const receiptMatch = pathname.match(/^\/api\/payments\/(\d+)\/receipt$/);
  if (receiptMatch && method === 'GET') {
    if (!['superadmin', 'registrator', 'kassir'].includes(currentUser.role)) return sendError(res, 403, 'Huquqingiz yo‘q');
    const id = Number(receiptMatch[1]);
    const [maps, pRows] = await Promise.all([
      fetchLookupMaps(),
      supabaseRest('payments', 'GET', { query: `select=*&id=${eq(id)}&limit=1` }),
    ]);
    const p = pRows?.[0];
    if (!p) return sendError(res, 404, 'Chek topilmadi');
    const sRows = await supabaseRest('students', 'GET', { query: `select=*&id=${eq(p.student_id)}&limit=1` });
    const s = sRows?.[0] || {};
    const branch = maps.branchMap[s.branch_id] || {};
    return sendJson(res, 200, {
      ok: true,
      receipt: {
        ...p,
        first_name: s.first_name || '',
        last_name: s.last_name || '',
        student_phone: s.phone || '',
        student_age: s.age || null,
        course_name: maps.courseMap[s.course_id]?.name || null,
        monthly_price: maps.courseMap[s.course_id]?.monthly_price || 0,
        group_name: maps.groupMap[s.group_id]?.name || null,
        branch_name: branch.name || null,
        branch_address: branch.address || '',
        branch_phone: branch.phone || '',
        cashier_name: maps.userMap[p.cashier_id]?.full_name || null,
        cashier_role: maps.userMap[p.cashier_id]?.role || null,
      },
    });
  }

  if (receiptMatch && (method === 'PATCH' || method === 'PUT')) {
    if (!['superadmin', 'registrator', 'kassir'].includes(currentUser.role)) return sendError(res, 403, 'Huquqingiz yo‘q');
    const id = Number(receiptMatch[1]);
    const body = await readBody(req);
    const receipt_file_url = cleanText(body.receipt_file_url, 400);
    if (!receipt_file_url || !isValidUrlOrPath(receipt_file_url)) return sendError(res, 400, 'Chek fayli manzili noto‘g‘ri');
    await supabaseRest('payments', 'PATCH', { query: `id=${eq(id)}`, body: { receipt_file_url } });
    return sendJson(res, 200, { ok: true, message: 'Chek fayli o‘quvchi to‘loviga biriktirildi' });
  }

  const statusMatch = pathname.match(/^\/api\/payments\/(\d+)\/status$/);
  if (statusMatch && method === 'PATCH') {
    if (!['superadmin', 'registrator'].includes(currentUser.role)) return sendError(res, 403, 'Faqat SuperAdmin va Registrator');
    const id = Number(statusMatch[1]);
    const body = await readBody(req);
    const status = cleanText(body.status, 20);
    if (!['confirmed', 'pending', 'refunded'].includes(status)) return sendError(res, 400, 'Noto‘g‘ri status');
    await supabaseRest('payments', 'PATCH', { query: `id=${eq(id)}`, body: { status } });
    return sendJson(res, 200, { ok: true, message: 'To‘lov statusi yangilandi' });
  }

  return sendError(res, 404, 'API endpoint topilmadi');
}

module.exports = { handleSupabaseApiRequest };
