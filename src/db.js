const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword } = require('./auth');
const { ensureUploadsDir } = require('./uploads');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'academy.db');

let dbInstance = null;

function initSchema(db) {
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS branches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      address TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('superadmin', 'admin', 'menejer', 'registrator', 'kassir')),
      branch_id INTEGER,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS courses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      monthly_price INTEGER NOT NULL CHECK (monthly_price >= 0),
      duration_months INTEGER NOT NULL DEFAULT 6,
      level TEXT NOT NULL DEFAULT 'Boshlang‘ich',
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_by INTEGER,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS team_and_interviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL CHECK (type IN ('teacher', 'support_teacher', 'interview')),
      full_name TEXT NOT NULL,
      role_title TEXT NOT NULL DEFAULT '',
      bio TEXT NOT NULL DEFAULT '',
      video_url TEXT NOT NULL DEFAULT '',
      photo_url TEXT NOT NULL DEFAULT '',
      branch_id INTEGER,
      created_by INTEGER,
      created_at TEXT NOT NULL,
      FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS groups_list (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      course_id INTEGER NOT NULL,
      branch_id INTEGER NOT NULL,
      teacher_id INTEGER,
      support_teacher_id INTEGER,
      schedule TEXT NOT NULL DEFAULT '',
      room TEXT NOT NULL DEFAULT '',
      max_students INTEGER NOT NULL DEFAULT 18,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'planned', 'completed')),
      created_by INTEGER,
      created_at TEXT NOT NULL,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE RESTRICT,
      FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE RESTRICT,
      FOREIGN KEY (teacher_id) REFERENCES team_and_interviews(id) ON DELETE SET NULL,
      FOREIGN KEY (support_teacher_id) REFERENCES team_and_interviews(id) ON DELETE SET NULL,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      age INTEGER NOT NULL CHECK (age >= 6 AND age <= 100),
      phone TEXT NOT NULL,
      branch_id INTEGER,
      course_id INTEGER,
      group_id INTEGER,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('lead', 'active', 'paused', 'graduated')),
      notes TEXT NOT NULL DEFAULT '',
      registered_by INTEGER,
      created_at TEXT NOT NULL,
      FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL,
      FOREIGN KEY (group_id) REFERENCES groups_list(id) ON DELETE SET NULL,
      FOREIGN KEY (registered_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_number TEXT NOT NULL UNIQUE,
      student_id INTEGER NOT NULL,
      amount INTEGER NOT NULL CHECK (amount > 0),
      method TEXT NOT NULL CHECK (method IN ('naqt', 'karta')),
      payment_month TEXT NOT NULL DEFAULT '',
      paid_at TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      receipt_file_url TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'pending', 'refunded')),
      cashier_id INTEGER,
      created_at TEXT NOT NULL,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE RESTRICT,
      FOREIGN KEY (cashier_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS site_cards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      section TEXT NOT NULL CHECK (section IN ('hero', 'features', 'courses_promo', 'gallery', 'branch_highlight')),
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      badge TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      link_url TEXT NOT NULL DEFAULT '',
      branch_id INTEGER,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER,
      created_at TEXT NOT NULL,
      FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE CASCADE,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_students_phone ON students(phone);
    CREATE INDEX IF NOT EXISTS idx_payments_student ON payments(student_id);
    CREATE INDEX IF NOT EXISTS idx_payments_paid_at ON payments(paid_at);
    CREATE INDEX IF NOT EXISTS idx_site_cards_section ON site_cards(section);
    CREATE INDEX IF NOT EXISTS idx_team_type ON team_and_interviews(type);
  `);
}

function seedDemoData(db) {
  const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (userCount > 0) return;

  const now = new Date().toISOString();

  // 1. Filiallar
  const insertBranch = db.prepare(
    'INSERT INTO branches (name, address, phone, created_at) VALUES (?, ?, ?, ?)'
  );
  const bChilonzor = Number(insertBranch.run('Chilonzor filiali', 'Toshkent sh., Bunyodkor ko‘chasi 15', '+998 71 200 11 01', now).lastInsertRowid);
  const bYunusobod = Number(insertBranch.run('Yunusobod filiali', 'Toshkent sh., Amir Temur shoh ko‘chasi 98', '+998 71 200 11 02', now).lastInsertRowid);
  const bSergeli = Number(insertBranch.run('Sergeli filiali', 'Toshkent sh., Yangi Sergeli ko‘chasi 42', '+998 71 200 11 03', now).lastInsertRowid);

  // 2. Foydalanuvchilar (har bir rol uchun 1 ta demo akkaunt)
  const insertUser = db.prepare(
    `INSERT INTO users (full_name, username, phone, password_hash, role, branch_id, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
  );
  const uSuper = Number(insertUser.run('Azizbek Karimov', 'superadmin', '+998 90 100 00 01', hashPassword('Super123!'), 'superadmin', null, now).lastInsertRowid);
  const uAdmin = Number(insertUser.run('Malika Yusupova', 'admin', '+998 90 100 00 02', hashPassword('Admin123!'), 'admin', bChilonzor, now).lastInsertRowid);
  const uMenejer = Number(insertUser.run('Sardor Toshmatov', 'menejer', '+998 90 100 00 03', hashPassword('Menejer123!'), 'menejer', bChilonzor, now).lastInsertRowid);
  const uReg = Number(insertUser.run('Dilnoza Rahmonova', 'registrator', '+998 90 100 00 04', hashPassword('Reg123!'), 'registrator', bChilonzor, now).lastInsertRowid);
  const uKassir = Number(insertUser.run('Javohir Olimov', 'kassir', '+998 90 100 00 05', hashPassword('Kassir123!'), 'kassir', bChilonzor, now).lastInsertRowid);
  // Qo'shimcha Yunusobod menejeri (filial chegarasini sinash uchun)
  insertUser.run('Nodira Islomova', 'menejer_y', '+998 90 100 00 06', hashPassword('Menejer123!'), 'menejer', bYunusobod, now);

  // 3. Kurslar va narxlar
  const insertCourse = db.prepare(
    `INSERT INTO courses (name, description, monthly_price, duration_months, level, is_active, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
  );
  const cFrontend = Number(insertCourse.run('Frontend React & TypeScript', 'HTML, CSS, JavaScript, React, Next.js va zamonaviy UI arxitektura', 1200000, 7, 'Boshlang‘ich', uReg, now).lastInsertRowid);
  const cBackend = Number(insertCourse.run('Backend Node.js & SQL', 'REST API, Auth/Session, SQLite/PostgreSQL, Payment integratsiya va xavfsizlik', 1400000, 8, 'O‘rta', uReg, now).lastInsertRowid);
  const cPython = Number(insertCourse.run('Python & AI Engineering', 'Python asoslari, Django/FastAPI, Telegram botlar va AI agentlar', 1350000, 7, 'Boshlang‘ich', uReg, now).lastInsertRowid);
  const cFlutter = Number(insertCourse.run('Flutter Mobile Dasturlash', 'Dart, iOS va Android uchun bitta kod bazasi bilan ilovalar yaratish', 1500000, 8, 'O‘rta', uReg, now).lastInsertRowid);

  // 4. O'qituvchilar, Support Teacherlar, Intervyular
  const insertTeam = db.prepare(
    `INSERT INTO team_and_interviews (type, full_name, role_title, bio, video_url, photo_url, branch_id, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const t1 = Number(insertTeam.run('teacher', 'Jasur Aliyev', 'Senior Backend Engineer', '7+ yillik tajriba. Node.js, PostgreSQL, to‘lov tizimlari va yuqori yuklamali APIlar bo‘yicha mentor.', '', '/assets/real-backend.jpg', bChilonzor, uAdmin, now).lastInsertRowid);
  const t2 = Number(insertTeam.run('teacher', 'Mohira Qodirova', 'Lead Frontend Developer', 'React, TypeScript va dizayn tizimlari bo‘yicha 6 yillik tajribaga ega ustoz.', '', '/assets/real-frontend.jpg', bYunusobod, uAdmin, now).lastInsertRowid);
  const t3 = Number(insertTeam.run('teacher', 'Bekzod Hamidov', 'AI & Python Mentor', 'Data engineering, FastAPI va LLM loyihalari bo‘yicha amaliyotchi mutaxassis.', '', '/assets/real-python.jpg', bSergeli, uSuper, now).lastInsertRowid);

  const st1 = Number(insertTeam.run('support_teacher', 'Diyorbek Usmonov', 'Backend Support Teacher', 'Har kuni amaliyot soatlarida o‘quvchilarning kodlarini ko‘rib chiqadi va uy vazifalarida yordam beradi.', '', '/assets/real-support.jpg', bChilonzor, uAdmin, now).lastInsertRowid);
  const st2 = Number(insertTeam.run('support_teacher', 'Kamola Nazarova', 'Frontend Support Teacher', 'CSS layout, JavaScript va React loyihalarida individual ko‘mak ko‘rsatadi.', '', '/assets/real-support.jpg', bYunusobod, uAdmin, now).lastInsertRowid);

  insertTeam.run('interview', 'Shohruh Ismoilov — 6 oyda ishga joylashdi', 'Junior Node.js Developer', 'Kursni bitirib, mahalliy fintech kompaniyasida to‘lov tizimlari jamoasiga qo‘shildi.', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', '/assets/real-interview.jpg', bChilonzor, uAdmin, now);
  insertTeam.run('interview', 'Ziyoda Abdullayeva — 0 dan Frontendga', 'Middle Frontend Engineer', 'Hech qanday tajribasiz boshlab, 7 oyda real loyiha bilan xalqaro jamoaga kirdi.', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', '/assets/real-interview.jpg', bYunusobod, uAdmin, now);

  // 5. Guruhlar
  const insertGroup = db.prepare(
    `INSERT INTO groups_list (name, course_id, branch_id, teacher_id, support_teacher_id, schedule, room, max_students, status, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const g1 = Number(insertGroup.run('BE-104 Node.js Pro', cBackend, bChilonzor, t1, st1, 'Du-Cho-Ju 18:30 - 20:30', '204-xona', 18, 'active', uAdmin, now).lastInsertRowid);
  const g2 = Number(insertGroup.run('FE-201 React Start', cFrontend, bYunusobod, t2, st2, 'Se-Pa-Sh 15:00 - 17:00', '108-xona', 20, 'active', uAdmin, now).lastInsertRowid);
  const g3 = Number(insertGroup.run('PY-302 AI Bootcamp', cPython, bSergeli, t3, st1, 'Du-Cho-Ju 14:00 - 16:00', '301-xona', 16, 'planned', uSuper, now).lastInsertRowid);

  // 6. O'quvchilar
  const insertStudent = db.prepare(
    `INSERT INTO students (first_name, last_name, age, phone, branch_id, course_id, group_id, status, notes, registered_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const s1 = Number(insertStudent.run('Ulug‘bek', 'Soliyev', 21, '+998 93 555 11 22', bChilonzor, cBackend, g1, 'active', 'Kechki guruhda o‘qiyapti', uReg, now).lastInsertRowid);
  const s2 = Number(insertStudent.run('Madina', 'Xolmatova', 19, '+998 94 444 22 33', bChilonzor, cBackend, g1, 'active', 'A‘lo natija ko‘rsatmoqda', uReg, now).lastInsertRowid);
  const s3 = Number(insertStudent.run('Oybek', 'Mirzayev', 24, '+998 97 333 44 55', bYunusobod, cFrontend, g2, 'active', 'Portfel loyiha boshladi', uReg, now).lastInsertRowid);
  const s4 = Number(insertStudent.run('Sevara', 'Bahromova', 18, '+998 99 222 55 66', bSergeli, cPython, g3, 'active', 'AI yo‘nalishiga qiziqadi', uReg, now).lastInsertRowid);
  insertStudent.run('Bobur', 'Shukurov', 20, '+998 91 111 77 88', bChilonzor, cFlutter, null, 'lead', 'Saytdan ariza qoldirdi', null, now);

  // 7. To'lovlar (namuna cheklar bilan)
  const insertPayment = db.prepare(
    `INSERT INTO payments (receipt_number, student_id, amount, method, payment_month, paid_at, notes, receipt_file_url, status, cashier_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?)`
  );
  insertPayment.run('CHK-2026-0001', s1, 1400000, 'karta', '2026-12', '2026-12-18 14:25:10', 'Dekabr oyi uchun to‘liq to‘lov', '', uKassir, now);
  insertPayment.run('CHK-2026-0002', s2, 1400000, 'naqt', '2026-12', '2026-12-18 17:40:05', 'Kassada naqt to‘landi', '', uKassir, now);
  insertPayment.run('CHK-2026-0003', s3, 600000, 'karta', '2026-12', '2026-12-19 10:15:32', 'Qisman to‘lov (qoldiq: 600 000 so‘m)', '', uKassir, now);

  // 8. Sayt kartalari (umumiy va filialga bog'langan)
  const insertCard = db.prepare(
    `INSERT INTO site_cards (section, title, subtitle, badge, image_url, link_url, branch_id, sort_order, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertCard.run('features', 'Real loyihalar va Payment tizimi', 'Har bir o‘quvchi haqiqiy backend, auth va to‘lov tizimlarini o‘zi yozadi.', 'Amaliyot 80%', '/assets/real-backend.jpg', '#kurslar', null, 1, uAdmin, now);
  insertCard.run('features', 'Har kuni Support Teacher yordami', 'Darsdan tashqari coworking va individual mentorlik orqali tez o‘sish.', 'Mentorlik', '/assets/real-support.jpg', '#jamoa', null, 2, uAdmin, now);
  insertCard.run('features', 'Ishga joylashish va Intervyu tayyorlov', 'Bitiruvchilar bilan real suhbatlar, CV va portfel tekshiruvi.', 'Karyera', '/assets/real-interview.jpg', '#intervyu', null, 3, uAdmin, now);
  insertCard.run('gallery', 'Zamonaviy o‘quv xonalarimiz', 'Qulay kompyuterlar, yuqori tezlikdagi internet va jamoaviy muhit.', 'Markaz', '/assets/real-frontend.jpg', '#royxat', null, 4, uAdmin, now);
  insertCard.run('branch_highlight', 'Chilonzor filiali — Yangi Backend laboratoriya', 'Bunyodkor ko‘chasi 15-uyda yangi 204-xona va kechki coworking ishga tushdi.', 'Chilonzor', '/assets/real-branch.jpg', '#royxat', bChilonzor, 1, uMenejer, now);
}

function getDb() {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  ensureUploadsDir();
  dbInstance = new DatabaseSync(DB_PATH);
  initSchema(dbInstance);
  seedDemoData(dbInstance);
  return dbInstance;
}

module.exports = {
  DATA_DIR,
  DB_PATH,
  getDb,
};
