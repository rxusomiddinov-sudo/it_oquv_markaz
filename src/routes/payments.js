const { sendJson, sendError, readJsonBody, cleanText, toInt, isValidUrlOrPath, formatDateTimeUz } = require('../helpers');

function generateReceiptNumber(db) {
  const year = new Date().getFullYear();
  const row = db
    .prepare("SELECT receipt_number FROM payments WHERE receipt_number LIKE ? ORDER BY id DESC LIMIT 1")
    .get(`CHK-${year}-%`);

  let nextNum = 1;
  if (row && row.receipt_number) {
    const parts = row.receipt_number.split('-');
    const parsed = Number(parts[2]);
    if (Number.isInteger(parsed)) nextNum = parsed + 1;
  }
  return `CHK-${year}-${String(nextNum).padStart(4, '0')}`;
}

async function handlePaymentRoutes(req, res, db, pathname, method, currentUser) {
  // ===== DASHBOARD KPI =====
  if (pathname === '/api/dashboard' && method === 'GET') {
    const todayPrefix = formatDateTimeUz().slice(0, 10);
    const totalStudents = db.prepare('SELECT COUNT(*) AS cnt FROM students').get().cnt;
    const activeStudents = db.prepare("SELECT COUNT(*) AS cnt FROM students WHERE status = 'active'").get().cnt;
    const leadStudents = db.prepare("SELECT COUNT(*) AS cnt FROM students WHERE status = 'lead'").get().cnt;
    const totalGroups = db.prepare('SELECT COUNT(*) AS cnt FROM groups_list').get().cnt;
    const totalUsers = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
    const totalBranches = db.prepare('SELECT COUNT(*) AS cnt FROM branches').get().cnt;
    const totalTeam = db.prepare('SELECT COUNT(*) AS cnt FROM team_and_interviews').get().cnt;
    const totalCards =
      currentUser.role === 'menejer'
        ? db.prepare('SELECT COUNT(*) AS cnt FROM site_cards WHERE branch_id = ?').get(currentUser.branch_id).cnt
        : db.prepare('SELECT COUNT(*) AS cnt FROM site_cards').get().cnt;

    const paymentStats = db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN status = 'confirmed' THEN amount ELSE 0 END), 0) AS total_revenue,
           COALESCE(SUM(CASE WHEN status = 'confirmed' AND method = 'naqt' THEN amount ELSE 0 END), 0) AS cash_total,
           COALESCE(SUM(CASE WHEN status = 'confirmed' AND method = 'karta' THEN amount ELSE 0 END), 0) AS card_total,
           COALESCE(SUM(CASE WHEN status = 'confirmed' AND paid_at LIKE ? THEN amount ELSE 0 END), 0) AS today_revenue,
           COUNT(CASE WHEN status = 'confirmed' THEN 1 END) AS total_payments
         FROM payments`
      )
      .get(`${todayPrefix}%`);

    const canSeeRevenue = ['superadmin', 'registrator', 'kassir'].includes(currentUser.role);

    const recentPayments = canSeeRevenue
      ? db
          .prepare(
            `SELECT p.id, p.receipt_number, p.amount, p.method, p.paid_at, p.status,
                    s.first_name || ' ' || s.last_name AS student_name, s.phone AS student_phone,
                    u.full_name AS cashier_name
             FROM payments p
             JOIN students s ON s.id = p.student_id
             LEFT JOIN users u ON u.id = p.cashier_id
             ORDER BY p.id DESC LIMIT 6`
          )
          .all()
      : [];

    sendJson(res, 200, {
      ok: true,
      stats: {
        totalStudents,
        activeStudents,
        leadStudents,
        totalGroups,
        totalUsers,
        totalBranches,
        totalTeam,
        totalCards,
        revenue: canSeeRevenue ? paymentStats : null,
      },
      recentPayments,
    });
    return true;
  }

  // ===== PAYMENTS LEDGER =====
  if (pathname === '/api/payments' && method === 'GET') {
    if (!['superadmin', 'registrator', 'kassir'].includes(currentUser.role)) {
      sendError(res, 403, 'To‘lov tizimiga kirish huquqingiz yo‘q');
      return true;
    }

    const urlObj = new URL(req.url, 'http://localhost');
    const search = cleanText(urlObj.searchParams.get('search') || '', 80);
    const methodFilter = cleanText(urlObj.searchParams.get('method') || '', 20);
    const studentId = toInt(urlObj.searchParams.get('student_id'));

    let sql = `
      SELECT p.*,
             s.first_name, s.last_name, s.phone AS student_phone, s.age AS student_age,
             c.name AS course_name,
             g.name AS group_name,
             b.name AS branch_name,
             u.full_name AS cashier_name,
             u.role AS cashier_role
      FROM payments p
      JOIN students s ON s.id = p.student_id
      LEFT JOIN courses c ON c.id = s.course_id
      LEFT JOIN groups_list g ON g.id = s.group_id
      LEFT JOIN branches b ON b.id = s.branch_id
      LEFT JOIN users u ON u.id = p.cashier_id
      WHERE 1=1
    `;
    const params = [];

    if (search) {
      const like = `%${search}%`;
      sql += ' AND (p.receipt_number LIKE ? OR s.first_name LIKE ? OR s.last_name LIKE ? OR s.phone LIKE ?)';
      params.push(like, like, like, like);
    }
    if (methodFilter === 'naqt' || methodFilter === 'karta') {
      sql += ' AND p.method = ?';
      params.push(methodFilter);
    }
    if (studentId) {
      sql += ' AND p.student_id = ?';
      params.push(studentId);
    }

    sql += ' ORDER BY p.id DESC';
    const payments = db.prepare(sql).all(...params);

    const summary = payments.reduce(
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

    sendJson(res, 200, { ok: true, payments, summary });
    return true;
  }

  // POST /api/payments — Kassir / Registrator / SuperAdmin to'lovni tasdiqlaydi
  if (pathname === '/api/payments' && method === 'POST') {
    if (!['superadmin', 'registrator', 'kassir'].includes(currentUser.role)) {
      sendError(res, 403, 'To‘lovni tasdiqlash huquqingiz yo‘q');
      return true;
    }

    const body = await readJsonBody(req);
    const student_id = toInt(body.student_id);
    const amount = toInt(body.amount);
    const payMethod = cleanText(body.method, 20).toLowerCase();
    const payment_month = cleanText(body.payment_month, 20) || formatDateTimeUz().slice(0, 7);
    const notes = cleanText(body.notes, 350);
    const receipt_file_url = cleanText(body.receipt_file_url, 400);

    if (!student_id) {
      sendError(res, 400, 'O‘quvchini tanlang');
      return true;
    }
    const student = db.prepare('SELECT id, first_name, last_name FROM students WHERE id = ?').get(student_id);
    if (!student) {
      sendError(res, 404, 'Bunday o‘quvchi topilmadi');
      return true;
    }
    if (!amount || amount <= 0) {
      sendError(res, 400, 'To‘lov summasini to‘g‘ri kiriting (0 dan katta)');
      return true;
    }
    if (payMethod !== 'naqt' && payMethod !== 'karta') {
      sendError(res, 400, 'To‘lov turi faqat "naqt" yoki "karta" bo‘lishi kerak');
      return true;
    }
    if (!isValidUrlOrPath(receipt_file_url)) {
      sendError(res, 400, 'Chek fayli manzili noto‘g‘ri');
      return true;
    }

    const receipt_number = generateReceiptNumber(db);
    const nowIso = new Date().toISOString();
    const paid_at = formatDateTimeUz(new Date());

    const result = db
      .prepare(
        `INSERT INTO payments (receipt_number, student_id, amount, method, payment_month, paid_at, notes, receipt_file_url, status, cashier_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?)`
      )
      .run(receipt_number, student_id, amount, payMethod, payment_month, paid_at, notes, receipt_file_url, currentUser.id, nowIso);

    // Agar o'quvchi "lead" bo'lsa, to'lovdan so'ng avtomatik "active" bo'ladi
    db.prepare("UPDATE students SET status = 'active' WHERE id = ? AND status = 'lead'").run(student_id);

    const created = db
      .prepare(
        `SELECT p.*, s.first_name, s.last_name, s.phone AS student_phone, s.age AS student_age,
                c.name AS course_name, g.name AS group_name, b.name AS branch_name,
                u.full_name AS cashier_name
         FROM payments p
         JOIN students s ON s.id = p.student_id
         LEFT JOIN courses c ON c.id = s.course_id
         LEFT JOIN groups_list g ON g.id = s.group_id
         LEFT JOIN branches b ON b.id = s.branch_id
         LEFT JOIN users u ON u.id = p.cashier_id
         WHERE p.id = ?`
      )
      .get(Number(result.lastInsertRowid));

    sendJson(res, 201, {
      ok: true,
      message: `To‘lov tasdiqlandi! Chek: ${receipt_number}`,
      payment: created,
    });
    return true;
  }

  // PATCH /api/payments/:id/receipt — Chek faylini o'quvchi to'loviga biriktirish
  const receiptFileMatch = pathname.match(/^\/api\/payments\/(\d+)\/receipt$/);
  if (receiptFileMatch && (method === 'PATCH' || method === 'PUT')) {
    if (!['superadmin', 'registrator', 'kassir'].includes(currentUser.role)) {
      sendError(res, 403, 'Chek biriktirish huquqingiz yo‘q');
      return true;
    }
    const id = Number(receiptFileMatch[1]);
    const body = await readJsonBody(req);
    const receipt_file_url = cleanText(body.receipt_file_url, 400);
    if (!receipt_file_url || !isValidUrlOrPath(receipt_file_url)) {
      sendError(res, 400, 'Chek fayli manzili noto‘g‘ri');
      return true;
    }
    const info = db.prepare('UPDATE payments SET receipt_file_url = ? WHERE id = ?').run(receipt_file_url, id);
    if (info.changes === 0) {
      sendError(res, 404, 'To‘lov topilmadi');
      return true;
    }
    sendJson(res, 200, { ok: true, message: 'Chek fayli o‘quvchi to‘loviga biriktirildi' });
    return true;
  }

  // GET /api/payments/:id/receipt — Chop etish/ko'rish uchun to'liq chek
  if (receiptFileMatch && method === 'GET') {
    if (!['superadmin', 'registrator', 'kassir'].includes(currentUser.role)) {
      sendError(res, 403, 'Chekni ko‘rish huquqingiz yo‘q');
      return true;
    }
    const id = Number(receiptFileMatch[1]);
    const receipt = db
      .prepare(
        `SELECT p.*, s.first_name, s.last_name, s.phone AS student_phone, s.age AS student_age,
                c.name AS course_name, c.monthly_price,
                g.name AS group_name,
                b.name AS branch_name, b.address AS branch_address, b.phone AS branch_phone,
                u.full_name AS cashier_name, u.role AS cashier_role
         FROM payments p
         JOIN students s ON s.id = p.student_id
         LEFT JOIN courses c ON c.id = s.course_id
         LEFT JOIN groups_list g ON g.id = s.group_id
         LEFT JOIN branches b ON b.id = s.branch_id
         LEFT JOIN users u ON u.id = p.cashier_id
         WHERE p.id = ?`
      )
      .get(id);

    if (!receipt) {
      sendError(res, 404, 'Chek topilmadi');
      return true;
    }
    sendJson(res, 200, { ok: true, receipt });
    return true;
  }

  // PATCH /api/payments/:id/status — Statusni yangilash (SuperAdmin / Registrator)
  const statusMatch = pathname.match(/^\/api\/payments\/(\d+)\/status$/);
  if (statusMatch && method === 'PATCH') {
    if (!['superadmin', 'registrator'].includes(currentUser.role)) {
      sendError(res, 403, 'To‘lov statusini o‘zgartirish faqat SuperAdmin va Registrator uchun');
      return true;
    }
    const id = Number(statusMatch[1]);
    const body = await readJsonBody(req);
    const status = cleanText(body.status, 20);
    if (!['confirmed', 'pending', 'refunded'].includes(status)) {
      sendError(res, 400, 'Noto‘g‘ri status');
      return true;
    }
    const info = db.prepare('UPDATE payments SET status = ? WHERE id = ?').run(status, id);
    if (info.changes === 0) {
      sendError(res, 404, 'To‘lov topilmadi');
      return true;
    }
    sendJson(res, 200, { ok: true, message: 'To‘lov statusi yangilandi' });
    return true;
  }

  return false;
}

module.exports = { handlePaymentRoutes };
