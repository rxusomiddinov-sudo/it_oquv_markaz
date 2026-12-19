const { sendJson, sendError, readJsonBody, cleanText, toInt } = require('../helpers');

async function handlePublicRoutes(req, res, db, pathname, method) {
  // GET /api/public/overview — Ommaviy sayt uchun barcha ma'lumotlar
  if (pathname === '/api/public/overview' && method === 'GET') {
    const branches = db
      .prepare('SELECT id, name, address, phone FROM branches ORDER BY id ASC')
      .all();

    const courses = db
      .prepare(
        `SELECT id, name, description, monthly_price, duration_months, level
         FROM courses WHERE is_active = 1 ORDER BY id ASC`
      )
      .all();

    const siteCards = db
      .prepare(
        `SELECT c.id, c.section, c.title, c.subtitle, c.badge, c.image_url, c.link_url,
                c.branch_id, b.name AS branch_name, c.sort_order, c.created_at
         FROM site_cards c
         LEFT JOIN branches b ON b.id = c.branch_id
         ORDER BY c.sort_order ASC, c.id DESC`
      )
      .all();

    const team = db
      .prepare(
        `SELECT t.id, t.type, t.full_name, t.role_title, t.bio, t.video_url, t.photo_url,
                t.branch_id, b.name AS branch_name, t.created_at
         FROM team_and_interviews t
         LEFT JOIN branches b ON b.id = t.branch_id
         ORDER BY t.id DESC`
      )
      .all();

    const groups = db
      .prepare(
        `SELECT g.id, g.name, g.schedule, g.room, g.max_students, g.status,
                c.name AS course_name, b.name AS branch_name,
                t.full_name AS teacher_name,
                (SELECT COUNT(*) FROM students s WHERE s.group_id = g.id AND s.status = 'active') AS student_count
         FROM groups_list g
         JOIN courses c ON c.id = g.course_id
         JOIN branches b ON b.id = g.branch_id
         LEFT JOIN team_and_interviews t ON t.id = g.teacher_id
         WHERE g.status IN ('active', 'planned')
         ORDER BY g.id DESC`
      )
      .all();

    const stats = {
      students: db.prepare("SELECT COUNT(*) AS cnt FROM students WHERE status IN ('active','graduated')").get().cnt,
      groups: db.prepare("SELECT COUNT(*) AS cnt FROM groups_list WHERE status IN ('active','planned')").get().cnt,
      teachers: db.prepare("SELECT COUNT(*) AS cnt FROM team_and_interviews WHERE type IN ('teacher','support_teacher')").get().cnt,
      branches: branches.length,
    };

    sendJson(res, 200, {
      ok: true,
      branches,
      courses,
      siteCards,
      teachers: team.filter((x) => x.type === 'teacher'),
      supportTeachers: team.filter((x) => x.type === 'support_teacher'),
      interviews: team.filter((x) => x.type === 'interview'),
      groups,
      stats,
    });
    return true;
  }

  // POST /api/public/register — Saytdan yangi o'quvchi arizasi
  if (pathname === '/api/public/register' && method === 'POST') {
    const body = await readJsonBody(req);
    const first_name = cleanText(body.first_name, 80);
    const last_name = cleanText(body.last_name, 80);
    const age = toInt(body.age);
    const phone = cleanText(body.phone, 40);
    const branch_id = toInt(body.branch_id);
    const course_id = toInt(body.course_id);
    const notes = cleanText(body.notes, 300);

    if (!first_name || !last_name) {
      sendError(res, 400, 'Ism va familyani kiritish majburiy');
      return true;
    }
    if (!age || age < 6 || age > 100) {
      sendError(res, 400, 'Yoshingizni to‘g‘ri kiriting (6 dan 100 gacha)');
      return true;
    }
    if (!phone || phone.length < 7) {
      sendError(res, 400, 'Telefon raqamingizni to‘g‘ri kiriting');
      return true;
    }

    const result = db
      .prepare(
        `INSERT INTO students (first_name, last_name, age, phone, branch_id, course_id, group_id, status, notes, registered_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, 'lead', ?, NULL, ?)`
      )
      .run(
        first_name,
        last_name,
        age,
        phone,
        branch_id || null,
        course_id || null,
        notes || 'Sayt orqali ariza qoldirdi',
        new Date().toISOString()
      );

    sendJson(res, 201, {
      ok: true,
      message: 'Arizangiz qabul qilindi! Registrator tez orada bog‘lanadi.',
      student_id: Number(result.lastInsertRowid),
    });
    return true;
  }

  return false;
}

module.exports = { handlePublicRoutes };
