const { ALL_ROLES, ROLE_LABELS, hashPassword } = require('../auth');
const { sendJson, sendError, readJsonBody, cleanText, toInt } = require('../helpers');

async function handleUsersAndBranchesRoutes(req, res, db, pathname, method, currentUser) {
  // GET /api/branches — Autentifikatsiyadan o'tgan barcha xodimlarga kerak (dropdownlar uchun)
  if (pathname === '/api/branches' && method === 'GET') {
    const branches = db
      .prepare(
        `SELECT b.*,
                (SELECT COUNT(*) FROM users u WHERE u.branch_id = b.id) AS staff_count,
                (SELECT COUNT(*) FROM groups_list g WHERE g.branch_id = b.id) AS group_count,
                (SELECT COUNT(*) FROM students s WHERE s.branch_id = b.id) AS student_count
         FROM branches b
         ORDER BY b.id ASC`
      )
      .all();
    sendJson(res, 200, { ok: true, branches });
    return true;
  }

  // POST /api/branches — Faqat SuperAdmin
  if (pathname === '/api/branches' && method === 'POST') {
    if (currentUser.role !== 'superadmin') {
      sendError(res, 403, 'Faqat SuperAdmin filial qo‘sha oladi');
      return true;
    }
    const body = await readJsonBody(req);
    const name = cleanText(body.name, 100);
    const address = cleanText(body.address, 200);
    const phone = cleanText(body.phone, 40);
    if (!name) {
      sendError(res, 400, 'Filial nomini kiriting');
      return true;
    }
    try {
      const result = db
        .prepare('INSERT INTO branches (name, address, phone, created_at) VALUES (?, ?, ?, ?)')
        .run(name, address, phone, new Date().toISOString());
      sendJson(res, 201, { ok: true, id: Number(result.lastInsertRowid), message: 'Filial qo‘shildi' });
    } catch {
      sendError(res, 409, 'Bunday nomdagi filial allaqachon mavjud');
    }
    return true;
  }

  // DELETE /api/branches/:id — Faqat SuperAdmin
  const branchMatch = pathname.match(/^\/api\/branches\/(\d+)$/);
  if (branchMatch && method === 'DELETE') {
    if (currentUser.role !== 'superadmin') {
      sendError(res, 403, 'Faqat SuperAdmin filialni o‘chira oladi');
      return true;
    }
    const id = Number(branchMatch[1]);
    try {
      const info = db.prepare('DELETE FROM branches WHERE id = ?').run(id);
      if (info.changes === 0) {
        sendError(res, 404, 'Filial topilmadi');
      } else {
        sendJson(res, 200, { ok: true, message: 'Filial o‘chirildi' });
      }
    } catch {
      sendError(res, 409, 'Bu filialda faol guruhlar mavjud, avval ularni ko‘chiring');
    }
    return true;
  }

  // ===== XODIMLAR (FAKAT SUPERADMIN) =====
  if (pathname === '/api/users' && method === 'GET') {
    if (currentUser.role !== 'superadmin') {
      sendError(res, 403, 'Xodimlarni ko‘rish faqat SuperAdmin uchun ruxsat etilgan');
      return true;
    }
    const users = db
      .prepare(
        `SELECT u.id, u.full_name, u.username, u.phone, u.role, u.branch_id,
                b.name AS branch_name, u.is_active, u.created_at
         FROM users u
         LEFT JOIN branches b ON b.id = u.branch_id
         ORDER BY u.id ASC`
      )
      .all()
      .map((u) => ({ ...u, role_label: ROLE_LABELS[u.role] || u.role }));
    sendJson(res, 200, { ok: true, users });
    return true;
  }

  if (pathname === '/api/users' && method === 'POST') {
    if (currentUser.role !== 'superadmin') {
      sendError(res, 403, 'Yangi admin, registrator, kassir yoki menejer qo‘shish faqat SuperAdmin uchun');
      return true;
    }
    const body = await readJsonBody(req);
    const full_name = cleanText(body.full_name, 100);
    const username = cleanText(body.username, 60).toLowerCase();
    const phone = cleanText(body.phone, 40);
    const password = String(body.password || '');
    const role = cleanText(body.role, 30);
    const branch_id = toInt(body.branch_id);

    if (!full_name || !username || !password) {
      sendError(res, 400, 'Ism-familya, login va parol majburiy');
      return true;
    }
    if (password.length < 6) {
      sendError(res, 400, 'Parol kamida 6 ta belgidan iborat bo‘lishi kerak');
      return true;
    }
    if (!ALL_ROLES.includes(role)) {
      sendError(res, 400, 'Noto‘g‘ri rol tanlandi');
      return true;
    }
    if (role === 'menejer' && !branch_id) {
      sendError(res, 400, 'Menejer uchun filial tanlash majburiy!');
      return true;
    }

    try {
      const result = db
        .prepare(
          `INSERT INTO users (full_name, username, phone, password_hash, role, branch_id, is_active, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
        )
        .run(full_name, username, phone, hashPassword(password), role, branch_id || null, new Date().toISOString());

      sendJson(res, 201, {
        ok: true,
        id: Number(result.lastInsertRowid),
        message: `${ROLE_LABELS[role]} muvaffaqiyatli qo‘shildi`,
      });
    } catch {
      sendError(res, 409, 'Bu login allaqachon band');
    }
    return true;
  }

  const userMatch = pathname.match(/^\/api\/users\/(\d+)$/);
  if (userMatch && method === 'PUT') {
    if (currentUser.role !== 'superadmin') {
      sendError(res, 403, 'Faqat SuperAdmin xodimni tahrirlashi mumkin');
      return true;
    }
    const id = Number(userMatch[1]);
    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!existing) {
      sendError(res, 404, 'Xodim topilmadi');
      return true;
    }
    const body = await readJsonBody(req);
    const full_name = cleanText(body.full_name, 100) || existing.full_name;
    const phone = body.phone !== undefined ? cleanText(body.phone, 40) : existing.phone;
    const role = body.role ? cleanText(body.role, 30) : existing.role;
    const branch_id = body.branch_id !== undefined ? toInt(body.branch_id) : existing.branch_id;
    const is_active = body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active;

    if (!ALL_ROLES.includes(role)) {
      sendError(res, 400, 'Noto‘g‘ri rol');
      return true;
    }
    if (role === 'menejer' && !branch_id) {
      sendError(res, 400, 'Menejer uchun filial tanlash majburiy');
      return true;
    }
    if (id === currentUser.id && !is_active) {
      sendError(res, 400, 'O‘zingizni bloklay olmaysiz');
      return true;
    }

    if (body.password && String(body.password).length >= 6) {
      db.prepare(
        `UPDATE users SET full_name = ?, phone = ?, role = ?, branch_id = ?, is_active = ?, password_hash = ?
         WHERE id = ?`
      ).run(full_name, phone, role, branch_id || null, is_active, hashPassword(String(body.password)), id);
    } else {
      db.prepare(
        `UPDATE users SET full_name = ?, phone = ?, role = ?, branch_id = ?, is_active = ?
         WHERE id = ?`
      ).run(full_name, phone, role, branch_id || null, is_active, id);
    }

    if (!is_active) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }

    sendJson(res, 200, { ok: true, message: 'Xodim ma‘lumotlari yangilandi' });
    return true;
  }

  if (userMatch && method === 'DELETE') {
    if (currentUser.role !== 'superadmin') {
      sendError(res, 403, 'Faqat SuperAdmin xodimni o‘chira oladi');
      return true;
    }
    const id = Number(userMatch[1]);
    if (id === currentUser.id) {
      sendError(res, 400, 'O‘zingizni o‘chira olmaysiz');
      return true;
    }
    const info = db.prepare('DELETE FROM users WHERE id = ?').run(id);
    if (info.changes === 0) {
      sendError(res, 404, 'Xodim topilmadi');
    } else {
      sendJson(res, 200, { ok: true, message: 'Xodim o‘chirildi' });
    }
    return true;
  }

  return false;
}

module.exports = { handleUsersAndBranchesRoutes };
