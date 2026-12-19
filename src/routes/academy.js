const { sendJson, sendError, readJsonBody, cleanText, toInt } = require('../helpers');

async function handleAcademyRoutes(req, res, db, pathname, method, currentUser) {
  // ===== KURSLAR VA NARXLAR (Registrator + SuperAdmin boshqaradi) =====
  if (pathname === '/api/courses' && method === 'GET') {
    const courses = db
      .prepare(
        `SELECT c.*, u.full_name AS updated_by_name,
                (SELECT COUNT(*) FROM groups_list g WHERE g.course_id = c.id) AS group_count,
                (SELECT COUNT(*) FROM students s WHERE s.course_id = c.id) AS student_count
         FROM courses c
         LEFT JOIN users u ON u.id = c.updated_by
         ORDER BY c.id ASC`
      )
      .all();
    sendJson(res, 200, { ok: true, courses });
    return true;
  }

  if (pathname === '/api/courses' && method === 'POST') {
    if (!['superadmin', 'registrator'].includes(currentUser.role)) {
      sendError(res, 403, 'Kurs va narxlarni boshqarish faqat Registrator va SuperAdmin uchun');
      return true;
    }
    const body = await readJsonBody(req);
    const name = cleanText(body.name, 120);
    const description = cleanText(body.description, 400);
    const monthly_price = toInt(body.monthly_price);
    const duration_months = toInt(body.duration_months, 6);
    const level = cleanText(body.level, 50) || 'Boshlang‘ich';

    if (!name || monthly_price === null || monthly_price < 0) {
      sendError(res, 400, 'Kurs nomi va oylik narxini to‘g‘ri kiriting');
      return true;
    }

    const result = db
      .prepare(
        `INSERT INTO courses (name, description, monthly_price, duration_months, level, is_active, updated_by, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .run(name, description, monthly_price, duration_months, level, currentUser.id, new Date().toISOString());

    sendJson(res, 201, { ok: true, id: Number(result.lastInsertRowid), message: 'Kurs qo‘shildi' });
    return true;
  }

  const courseMatch = pathname.match(/^\/api\/courses\/(\d+)$/);
  if (courseMatch && (method === 'PUT' || method === 'DELETE')) {
    if (!['superadmin', 'registrator'].includes(currentUser.role)) {
      sendError(res, 403, 'Narxlarni o‘zgartirish faqat Registrator va SuperAdmin uchun');
      return true;
    }
    const id = Number(courseMatch[1]);
    const existing = db.prepare('SELECT * FROM courses WHERE id = ?').get(id);
    if (!existing) {
      sendError(res, 404, 'Kurs topilmadi');
      return true;
    }

    if (method === 'DELETE') {
      try {
        db.prepare('DELETE FROM courses WHERE id = ?').run(id);
        sendJson(res, 200, { ok: true, message: 'Kurs o‘chirildi' });
      } catch {
        sendError(res, 409, 'Bu kursga bog‘langan guruhlar bor. O‘chirish o‘rniga nofaol qiling');
      }
      return true;
    }

    const body = await readJsonBody(req);
    const name = body.name !== undefined ? cleanText(body.name, 120) : existing.name;
    const description = body.description !== undefined ? cleanText(body.description, 400) : existing.description;
    const monthly_price = body.monthly_price !== undefined ? toInt(body.monthly_price) : existing.monthly_price;
    const duration_months = body.duration_months !== undefined ? toInt(body.duration_months, 6) : existing.duration_months;
    const level = body.level !== undefined ? cleanText(body.level, 50) : existing.level;
    const is_active = body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active;

    if (monthly_price === null || monthly_price < 0) {
      sendError(res, 400, 'Narx manfiy bo‘lishi mumkin emas');
      return true;
    }

    db.prepare(
      `UPDATE courses
       SET name = ?, description = ?, monthly_price = ?, duration_months = ?, level = ?, is_active = ?, updated_by = ?, updated_at = ?
       WHERE id = ?`
    ).run(name, description, monthly_price, duration_months, level, is_active, currentUser.id, new Date().toISOString(), id);

    sendJson(res, 200, { ok: true, message: 'Kurs va narx yangilandi' });
    return true;
  }

  // ===== GURUHLAR (Admin + SuperAdmin boshqaradi) =====
  if (pathname === '/api/groups' && method === 'GET') {
    const groups = db
      .prepare(
        `SELECT g.*,
                c.name AS course_name, c.monthly_price,
                b.name AS branch_name,
                t.full_name AS teacher_name,
                st.full_name AS support_teacher_name,
                u.full_name AS creator_name,
                (SELECT COUNT(*) FROM students s WHERE s.group_id = g.id) AS student_count
         FROM groups_list g
         JOIN courses c ON c.id = g.course_id
         JOIN branches b ON b.id = g.branch_id
         LEFT JOIN team_and_interviews t ON t.id = g.teacher_id
         LEFT JOIN team_and_interviews st ON st.id = g.support_teacher_id
         LEFT JOIN users u ON u.id = g.created_by
         ORDER BY g.id DESC`
      )
      .all();
    sendJson(res, 200, { ok: true, groups });
    return true;
  }

  if (pathname === '/api/groups' && method === 'POST') {
    if (!['superadmin', 'admin'].includes(currentUser.role)) {
      sendError(res, 403, 'Yangi guruh ochish faqat Admin va SuperAdmin uchun');
      return true;
    }
    const body = await readJsonBody(req);
    const name = cleanText(body.name, 100);
    const course_id = toInt(body.course_id);
    const branch_id = toInt(body.branch_id);
    const teacher_id = toInt(body.teacher_id);
    const support_teacher_id = toInt(body.support_teacher_id);
    const schedule = cleanText(body.schedule, 100);
    const room = cleanText(body.room, 40);
    const max_students = toInt(body.max_students, 18);
    const status = ['active', 'planned', 'completed'].includes(body.status) ? body.status : 'active';

    if (!name || !course_id || !branch_id) {
      sendError(res, 400, 'Guruh nomi, kurs va filial majburiy');
      return true;
    }

    const result = db
      .prepare(
        `INSERT INTO groups_list (name, course_id, branch_id, teacher_id, support_teacher_id, schedule, room, max_students, status, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(name, course_id, branch_id, teacher_id || null, support_teacher_id || null, schedule, room, max_students, status, currentUser.id, new Date().toISOString());

    sendJson(res, 201, { ok: true, id: Number(result.lastInsertRowid), message: 'Yangi guruh ochildi' });
    return true;
  }

  const groupMatch = pathname.match(/^\/api\/groups\/(\d+)$/);
  if (groupMatch && (method === 'PUT' || method === 'DELETE')) {
    if (!['superadmin', 'admin'].includes(currentUser.role)) {
      sendError(res, 403, 'Guruhni boshqarish faqat Admin va SuperAdmin uchun');
      return true;
    }
    const id = Number(groupMatch[1]);
    const existing = db.prepare('SELECT * FROM groups_list WHERE id = ?').get(id);
    if (!existing) {
      sendError(res, 404, 'Guruh topilmadi');
      return true;
    }

    if (method === 'DELETE') {
      db.prepare('DELETE FROM groups_list WHERE id = ?').run(id);
      sendJson(res, 200, { ok: true, message: 'Guruh o‘chirildi' });
      return true;
    }

    const body = await readJsonBody(req);
    const name = body.name !== undefined ? cleanText(body.name, 100) : existing.name;
    const course_id = body.course_id !== undefined ? toInt(body.course_id) : existing.course_id;
    const branch_id = body.branch_id !== undefined ? toInt(body.branch_id) : existing.branch_id;
    const teacher_id = body.teacher_id !== undefined ? toInt(body.teacher_id) : existing.teacher_id;
    const support_teacher_id = body.support_teacher_id !== undefined ? toInt(body.support_teacher_id) : existing.support_teacher_id;
    const schedule = body.schedule !== undefined ? cleanText(body.schedule, 100) : existing.schedule;
    const room = body.room !== undefined ? cleanText(body.room, 40) : existing.room;
    const max_students = body.max_students !== undefined ? toInt(body.max_students, 18) : existing.max_students;
    const status = ['active', 'planned', 'completed'].includes(body.status) ? body.status : existing.status;

    db.prepare(
      `UPDATE groups_list
       SET name = ?, course_id = ?, branch_id = ?, teacher_id = ?, support_teacher_id = ?, schedule = ?, room = ?, max_students = ?, status = ?
       WHERE id = ?`
    ).run(name, course_id, branch_id, teacher_id || null, support_teacher_id || null, schedule, room, max_students, status, id);

    sendJson(res, 200, { ok: true, message: 'Guruh yangilandi' });
    return true;
  }

  // ===== O'QUVCHILAR =====
  if (pathname === '/api/students' && method === 'GET') {
    if (!['superadmin', 'admin', 'registrator', 'kassir'].includes(currentUser.role)) {
      sendError(res, 403, 'O‘quvchilar ro‘yxatini ko‘rish huquqingiz yo‘q');
      return true;
    }

    const urlObj = new URL(req.url, 'http://localhost');
    const search = cleanText(urlObj.searchParams.get('search') || '', 80);
    const groupId = toInt(urlObj.searchParams.get('group_id'));
    const statusFilter = cleanText(urlObj.searchParams.get('status') || '', 20);

    let sql = `
      SELECT s.*,
             b.name AS branch_name,
             c.name AS course_name,
             c.monthly_price AS course_price,
             g.name AS group_name,
             u.full_name AS registered_by_name,
             COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.student_id = s.id AND p.status = 'confirmed'), 0) AS total_paid,
             (SELECT COUNT(*) FROM payments p WHERE p.student_id = s.id AND p.status = 'confirmed') AS payment_count
      FROM students s
      LEFT JOIN branches b ON b.id = s.branch_id
      LEFT JOIN courses c ON c.id = s.course_id
      LEFT JOIN groups_list g ON g.id = s.group_id
      LEFT JOIN users u ON u.id = s.registered_by
      WHERE 1=1
    `;
    const params = [];

    if (search) {
      const like = `%${search}%`;
      sql += ' AND (s.first_name LIKE ? OR s.last_name LIKE ? OR s.phone LIKE ? OR (s.first_name || \' \' || s.last_name) LIKE ?)';
      params.push(like, like, like, like);
    }
    if (groupId) {
      sql += ' AND s.group_id = ?';
      params.push(groupId);
    }
    if (['lead', 'active', 'paused', 'graduated'].includes(statusFilter)) {
      sql += ' AND s.status = ?';
      params.push(statusFilter);
    }

    sql += ' ORDER BY s.id DESC';
    const students = db.prepare(sql).all(...params);
    sendJson(res, 200, { ok: true, students });
    return true;
  }

  const studentDetailMatch = pathname.match(/^\/api\/students\/(\d+)$/);
  if (studentDetailMatch && method === 'GET') {
    if (!['superadmin', 'admin', 'registrator', 'kassir'].includes(currentUser.role)) {
      sendError(res, 403, 'Huquqingiz yetarli emas');
      return true;
    }
    const id = Number(studentDetailMatch[1]);
    const student = db
      .prepare(
        `SELECT s.*, b.name AS branch_name, c.name AS course_name, c.monthly_price AS course_price,
                g.name AS group_name, u.full_name AS registered_by_name
         FROM students s
         LEFT JOIN branches b ON b.id = s.branch_id
         LEFT JOIN courses c ON c.id = s.course_id
         LEFT JOIN groups_list g ON g.id = s.group_id
         LEFT JOIN users u ON u.id = s.registered_by
         WHERE s.id = ?`
      )
      .get(id);

    if (!student) {
      sendError(res, 404, 'O‘quvchi topilmadi');
      return true;
    }

    const payments = db
      .prepare(
        `SELECT p.*, u.full_name AS cashier_name
         FROM payments p
         LEFT JOIN users u ON u.id = p.cashier_id
         WHERE p.student_id = ?
         ORDER BY p.id DESC`
      )
      .all(id);

    sendJson(res, 200, { ok: true, student, payments });
    return true;
  }

  if (pathname === '/api/students' && method === 'POST') {
    if (!['superadmin', 'registrator'].includes(currentUser.role)) {
      sendError(res, 403, 'Yangi o‘quvchini ro‘yxatdan o‘tkazish faqat Registrator va SuperAdmin uchun');
      return true;
    }
    const body = await readJsonBody(req);
    const first_name = cleanText(body.first_name, 80);
    const last_name = cleanText(body.last_name, 80);
    const age = toInt(body.age);
    const phone = cleanText(body.phone, 40);
    const branch_id = toInt(body.branch_id);
    const course_id = toInt(body.course_id);
    const group_id = toInt(body.group_id);
    const status = ['lead', 'active', 'paused', 'graduated'].includes(body.status) ? body.status : 'active';
    const notes = cleanText(body.notes, 300);

    if (!first_name || !last_name || !phone) {
      sendError(res, 400, 'Ism, familya va telefon raqam majburiy');
      return true;
    }
    if (!age || age < 6 || age > 100) {
      sendError(res, 400, 'Yoshi 6 dan 100 gacha bo‘lishi kerak');
      return true;
    }

    const result = db
      .prepare(
        `INSERT INTO students (first_name, last_name, age, phone, branch_id, course_id, group_id, status, notes, registered_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(first_name, last_name, age, phone, branch_id || null, course_id || null, group_id || null, status, notes, currentUser.id, new Date().toISOString());

    sendJson(res, 201, {
      ok: true,
      id: Number(result.lastInsertRowid),
      message: 'O‘quvchi muvaffaqiyatli ro‘yxatdan o‘tkazildi',
    });
    return true;
  }

  if (studentDetailMatch && (method === 'PUT' || method === 'DELETE')) {
    if (!['superadmin', 'registrator'].includes(currentUser.role)) {
      sendError(res, 403, 'O‘quvchini tahrirlash faqat Registrator va SuperAdmin uchun');
      return true;
    }
    const id = Number(studentDetailMatch[1]);
    const existing = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
    if (!existing) {
      sendError(res, 404, 'O‘quvchi topilmadi');
      return true;
    }

    if (method === 'DELETE') {
      try {
        db.prepare('DELETE FROM students WHERE id = ?').run(id);
        sendJson(res, 200, { ok: true, message: 'O‘quvchi o‘chirildi' });
      } catch {
        sendError(res, 409, 'Bu o‘quvchining to‘lov tarixi bor, o‘chirib bo‘lmaydi (statusini o‘zgartiring)');
      }
      return true;
    }

    const body = await readJsonBody(req);
    const first_name = body.first_name !== undefined ? cleanText(body.first_name, 80) : existing.first_name;
    const last_name = body.last_name !== undefined ? cleanText(body.last_name, 80) : existing.last_name;
    const age = body.age !== undefined ? toInt(body.age, existing.age) : existing.age;
    const phone = body.phone !== undefined ? cleanText(body.phone, 40) : existing.phone;
    const branch_id = body.branch_id !== undefined ? toInt(body.branch_id) : existing.branch_id;
    const course_id = body.course_id !== undefined ? toInt(body.course_id) : existing.course_id;
    const group_id = body.group_id !== undefined ? toInt(body.group_id) : existing.group_id;
    const status = ['lead', 'active', 'paused', 'graduated'].includes(body.status) ? body.status : existing.status;
    const notes = body.notes !== undefined ? cleanText(body.notes, 300) : existing.notes;

    db.prepare(
      `UPDATE students
       SET first_name = ?, last_name = ?, age = ?, phone = ?, branch_id = ?, course_id = ?, group_id = ?, status = ?, notes = ?
       WHERE id = ?`
    ).run(first_name, last_name, age, phone, branch_id || null, course_id || null, group_id || null, status, notes, id);

    sendJson(res, 200, { ok: true, message: 'O‘quvchi ma‘lumotlari yangilandi' });
    return true;
  }

  return false;
}

module.exports = { handleAcademyRoutes };
