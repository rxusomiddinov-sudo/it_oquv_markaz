const { sendJson, sendError, readJsonBody, cleanText, toInt, isValidUrlOrPath } = require('../helpers');

const VALID_SECTIONS = ['hero', 'features', 'courses_promo', 'gallery', 'branch_highlight'];
const VALID_TEAM_TYPES = ['teacher', 'support_teacher', 'interview'];

async function handleContentRoutes(req, res, db, pathname, method, currentUser) {
  // ===== SAYT BO'LIMLARI VA KARTALAR (SITE CARDS) =====
  if (pathname === '/api/cards' && method === 'GET') {
    if (!['superadmin', 'admin', 'menejer'].includes(currentUser.role)) {
      sendError(res, 403, 'Bu bo‘limga kirish huquqingiz yo‘q');
      return true;
    }

    const baseQuery = `
      SELECT c.*, b.name AS branch_name, u.full_name AS creator_name, u.role AS creator_role
      FROM site_cards c
      LEFT JOIN branches b ON b.id = c.branch_id
      LEFT JOIN users u ON u.id = c.created_by
    `;

    // Menejer faqat o'z filialiga tegishli kartalarni ko'radi!
    const cards =
      currentUser.role === 'menejer'
        ? db.prepare(`${baseQuery} WHERE c.branch_id = ? ORDER BY c.sort_order ASC, c.id DESC`).all(currentUser.branch_id)
        : db.prepare(`${baseQuery} ORDER BY c.sort_order ASC, c.id DESC`).all();

    sendJson(res, 200, { ok: true, cards });
    return true;
  }

  if (pathname === '/api/cards' && method === 'POST') {
    if (!['superadmin', 'admin', 'menejer'].includes(currentUser.role)) {
      sendError(res, 403, 'Kartochka qo‘shish huquqingiz yo‘q');
      return true;
    }

    const body = await readJsonBody(req);
    const section = cleanText(body.section, 40) || 'features';
    const title = cleanText(body.title, 140);
    const subtitle = cleanText(body.subtitle, 350);
    const badge = cleanText(body.badge, 40);
    const image_url = cleanText(body.image_url, 400);
    const link_url = cleanText(body.link_url, 300);
    const sort_order = toInt(body.sort_order, 0);
    let branch_id = toInt(body.branch_id);

    if (!title) {
      sendError(res, 400, 'Karta sarlavhasini kiriting');
      return true;
    }
    if (!VALID_SECTIONS.includes(section)) {
      sendError(res, 400, 'Noto‘g‘ri sayt bo‘limi');
      return true;
    }
    if (!isValidUrlOrPath(image_url) || !isValidUrlOrPath(link_url)) {
      sendError(res, 400, 'Rasm yoki havola URL manzili noto‘g‘ri');
      return true;
    }

    // Menejer qat'iy ravishda FAQAT o'z filialiga yuklay oladi!
    if (currentUser.role === 'menejer') {
      if (!currentUser.branch_id) {
        sendError(res, 403, 'Sizga filial biriktirilmagan');
        return true;
      }
      if (branch_id && branch_id !== currentUser.branch_id) {
        sendError(res, 403, 'Menejer faqat o‘z filialiga karta yuklay oladi!');
        return true;
      }
      branch_id = currentUser.branch_id;
    }

    const result = db
      .prepare(
        `INSERT INTO site_cards (section, title, subtitle, badge, image_url, link_url, branch_id, sort_order, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(section, title, subtitle, badge, image_url, link_url, branch_id || null, sort_order, currentUser.id, new Date().toISOString());

    sendJson(res, 201, {
      ok: true,
      id: Number(result.lastInsertRowid),
      message: 'Karta muvaffaqiyatli yuklandi',
    });
    return true;
  }

  const cardMatch = pathname.match(/^\/api\/cards\/(\d+)$/);
  if (cardMatch && (method === 'PUT' || method === 'DELETE')) {
    if (!['superadmin', 'admin', 'menejer'].includes(currentUser.role)) {
      sendError(res, 403, 'Huquqingiz yetarli emas');
      return true;
    }
    const id = Number(cardMatch[1]);
    const existing = db.prepare('SELECT * FROM site_cards WHERE id = ?').get(id);
    if (!existing) {
      sendError(res, 404, 'Karta topilmadi');
      return true;
    }
    if (currentUser.role === 'menejer' && existing.branch_id !== currentUser.branch_id) {
      sendError(res, 403, 'Siz faqat o‘z filialingiz kartalarini boshqara olasiz!');
      return true;
    }

    if (method === 'DELETE') {
      db.prepare('DELETE FROM site_cards WHERE id = ?').run(id);
      sendJson(res, 200, { ok: true, message: 'Karta o‘chirildi' });
      return true;
    }

    const body = await readJsonBody(req);
    const section = body.section ? cleanText(body.section, 40) : existing.section;
    const title = body.title !== undefined ? cleanText(body.title, 140) : existing.title;
    const subtitle = body.subtitle !== undefined ? cleanText(body.subtitle, 350) : existing.subtitle;
    const badge = body.badge !== undefined ? cleanText(body.badge, 40) : existing.badge;
    const image_url = body.image_url !== undefined ? cleanText(body.image_url, 400) : existing.image_url;
    const link_url = body.link_url !== undefined ? cleanText(body.link_url, 300) : existing.link_url;
    const sort_order = body.sort_order !== undefined ? toInt(body.sort_order, 0) : existing.sort_order;
    let branch_id = body.branch_id !== undefined ? toInt(body.branch_id) : existing.branch_id;

    if (currentUser.role === 'menejer') {
      branch_id = currentUser.branch_id;
    }

    db.prepare(
      `UPDATE site_cards
       SET section = ?, title = ?, subtitle = ?, badge = ?, image_url = ?, link_url = ?, branch_id = ?, sort_order = ?
       WHERE id = ?`
    ).run(section, title, subtitle, badge, image_url, link_url, branch_id || null, sort_order, id);

    sendJson(res, 200, { ok: true, message: 'Karta yangilandi' });
    return true;
  }

  // ===== TEACHER / SUPPORT TEACHER / INTERVIEW =====
  if (pathname === '/api/team' && method === 'GET') {
    const urlObj = new URL(req.url, 'http://localhost');
    const typeFilter = urlObj.searchParams.get('type');

    let query = `
      SELECT t.*, b.name AS branch_name, u.full_name AS creator_name, u.role AS creator_role
      FROM team_and_interviews t
      LEFT JOIN branches b ON b.id = t.branch_id
      LEFT JOIN users u ON u.id = t.created_by
    `;
    const params = [];
    if (typeFilter && VALID_TEAM_TYPES.includes(typeFilter)) {
      query += ' WHERE t.type = ?';
      params.push(typeFilter);
    }
    query += ' ORDER BY t.id DESC';

    const items = db.prepare(query).all(...params);
    sendJson(res, 200, { ok: true, items });
    return true;
  }

  if (pathname === '/api/team' && method === 'POST') {
    if (!['superadmin', 'admin'].includes(currentUser.role)) {
      sendError(res, 403, 'Teacher, Support Teacher va Interview yuklash faqat Admin va SuperAdmin uchun');
      return true;
    }
    const body = await readJsonBody(req);
    const type = cleanText(body.type, 30);
    const full_name = cleanText(body.full_name, 140);
    const role_title = cleanText(body.role_title, 120);
    const bio = cleanText(body.bio, 500);
    const video_url = cleanText(body.video_url, 300);
    const photo_url = cleanText(body.photo_url, 400);
    const branch_id = toInt(body.branch_id);

    if (!VALID_TEAM_TYPES.includes(type)) {
      sendError(res, 400, 'Turi noto‘g‘ri (teacher, support_teacher yoki interview)');
      return true;
    }
    if (!full_name) {
      sendError(res, 400, 'Ism-familya yoki sarlavhani kiriting');
      return true;
    }
    if (!isValidUrlOrPath(video_url) || !isValidUrlOrPath(photo_url)) {
      sendError(res, 400, 'URL manzili noto‘g‘ri');
      return true;
    }

    const result = db
      .prepare(
        `INSERT INTO team_and_interviews (type, full_name, role_title, bio, video_url, photo_url, branch_id, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(type, full_name, role_title, bio, video_url, photo_url, branch_id || null, currentUser.id, new Date().toISOString());

    sendJson(res, 201, {
      ok: true,
      id: Number(result.lastInsertRowid),
      message: 'Muvaffaqiyatli yuklandi (SuperAdmindan ham ko‘rinadi)',
    });
    return true;
  }

  const teamMatch = pathname.match(/^\/api\/team\/(\d+)$/);
  if (teamMatch && (method === 'PUT' || method === 'DELETE')) {
    if (!['superadmin', 'admin'].includes(currentUser.role)) {
      sendError(res, 403, 'Faqat Admin va SuperAdmin tahrirlashi mumkin');
      return true;
    }
    const id = Number(teamMatch[1]);
    const existing = db.prepare('SELECT * FROM team_and_interviews WHERE id = ?').get(id);
    if (!existing) {
      sendError(res, 404, 'Yozuv topilmadi');
      return true;
    }

    if (method === 'DELETE') {
      db.prepare('DELETE FROM team_and_interviews WHERE id = ?').run(id);
      sendJson(res, 200, { ok: true, message: 'O‘chirildi' });
      return true;
    }

    const body = await readJsonBody(req);
    const full_name = body.full_name !== undefined ? cleanText(body.full_name, 140) : existing.full_name;
    const role_title = body.role_title !== undefined ? cleanText(body.role_title, 120) : existing.role_title;
    const bio = body.bio !== undefined ? cleanText(body.bio, 500) : existing.bio;
    const video_url = body.video_url !== undefined ? cleanText(body.video_url, 300) : existing.video_url;
    const photo_url = body.photo_url !== undefined ? cleanText(body.photo_url, 400) : existing.photo_url;
    const branch_id = body.branch_id !== undefined ? toInt(body.branch_id) : existing.branch_id;

    db.prepare(
      `UPDATE team_and_interviews
       SET full_name = ?, role_title = ?, bio = ?, video_url = ?, photo_url = ?, branch_id = ?
       WHERE id = ?`
    ).run(full_name, role_title, bio, video_url, photo_url, branch_id || null, id);

    sendJson(res, 200, { ok: true, message: 'Yangilandi' });
    return true;
  }

  return false;
}

module.exports = { handleContentRoutes };
