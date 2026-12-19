// Supabase ga boshlang'ich demo ma'lumotlarni yuklash skripti.
// Ishlatish: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/seed-supabase.js

require('../src/env').loadEnvFile();
const { hashPassword } = require('../src/auth');
const { isSupabaseEnabled, supabaseRest } = require('../src/supabase');

async function seed() {
  if (!isSupabaseEnabled()) {
    console.error('Xato: SUPABASE_URL va SUPABASE_SERVICE_ROLE_KEY environment variable larni bering!');
    process.exit(1);
  }

  const existing = await supabaseRest('users', 'GET', { query: 'select=id&limit=1' });
  if (Array.isArray(existing) && existing.length > 0) {
    console.log('Supabase bazasida ma’lumotlar allaqachon mavjud. Seed o‘tkazib yuborildi.');
    return;
  }

  const now = new Date().toISOString();

  // 1. Filiallar
  const branches = await supabaseRest('branches', 'POST', {
    body: [
      { name: 'Chilonzor filiali', address: 'Toshkent sh., Bunyodkor ko‘chasi 15', phone: '+998 71 200 11 01', created_at: now },
      { name: 'Yunusobod filiali', address: 'Toshkent sh., Amir Temur shoh ko‘chasi 98', phone: '+998 71 200 11 02', created_at: now },
      { name: 'Sergeli filiali', address: 'Toshkent sh., Yangi Sergeli ko‘chasi 42', phone: '+998 71 200 11 03', created_at: now },
    ],
  });
  const [bChilonzor, bYunusobod, bSergeli] = branches.map((b) => b.id);

  // 2. Xodimlar
  const users = await supabaseRest('users', 'POST', {
    body: [
      { full_name: 'Azizbek Karimov', username: 'superadmin', phone: '+998 90 100 00 01', password_hash: hashPassword('Super123!'), role: 'superadmin', branch_id: null, is_active: true, created_at: now },
      { full_name: 'Malika Yusupova', username: 'admin', phone: '+998 90 100 00 02', password_hash: hashPassword('Admin123!'), role: 'admin', branch_id: bChilonzor, is_active: true, created_at: now },
      { full_name: 'Sardor Toshmatov', username: 'menejer', phone: '+998 90 100 00 03', password_hash: hashPassword('Menejer123!'), role: 'menejer', branch_id: bChilonzor, is_active: true, created_at: now },
      { full_name: 'Dilnoza Rahmonova', username: 'registrator', phone: '+998 90 100 00 04', password_hash: hashPassword('Reg123!'), role: 'registrator', branch_id: bChilonzor, is_active: true, created_at: now },
      { full_name: 'Javohir Olimov', username: 'kassir', phone: '+998 90 100 00 05', password_hash: hashPassword('Kassir123!'), role: 'kassir', branch_id: bChilonzor, is_active: true, created_at: now },
      { full_name: 'Nodira Islomova', username: 'menejer_y', phone: '+998 90 100 00 06', password_hash: hashPassword('Menejer123!'), role: 'menejer', branch_id: bYunusobod, is_active: true, created_at: now },
    ],
  });
  const [uSuper, uAdmin, uMenejer, uReg, uKassir] = users.map((u) => u.id);

  // 3. Kurslar
  const courses = await supabaseRest('courses', 'POST', {
    body: [
      { name: 'Frontend React & TypeScript', description: 'HTML, CSS, JavaScript, React, Next.js va zamonaviy UI arxitektura', monthly_price: 1200000, duration_months: 7, level: 'Boshlang‘ich', is_active: true, updated_by: uReg, updated_at: now },
      { name: 'Backend Node.js & SQL', description: 'REST API, Auth/Session, SQLite/PostgreSQL, Payment integratsiya va xavfsizlik', monthly_price: 1400000, duration_months: 8, level: 'O‘rta', is_active: true, updated_by: uReg, updated_at: now },
      { name: 'Python & AI Engineering', description: 'Python asoslari, Django/FastAPI, Telegram botlar va AI agentlar', monthly_price: 1350000, duration_months: 7, level: 'Boshlang‘ich', is_active: true, updated_by: uReg, updated_at: now },
      { name: 'Flutter Mobile Dasturlash', description: 'Dart, iOS va Android uchun bitta kod bazasi bilan ilovalar yaratish', monthly_price: 1500000, duration_months: 8, level: 'O‘rta', is_active: true, updated_by: uReg, updated_at: now },
    ],
  });
  const [cFrontend, cBackend, cPython, cFlutter] = courses.map((c) => c.id);

  // 4. Team & Interviews
  const team = await supabaseRest('team_and_interviews', 'POST', {
    body: [
      { type: 'teacher', full_name: 'Jasur Aliyev', role_title: 'Senior Backend Engineer', bio: '7+ yillik tajriba. Node.js, PostgreSQL, to‘lov tizimlari va yuqori yuklamali APIlar bo‘yicha mentor.', video_url: '', photo_url: '/assets/real-backend.jpg', branch_id: bChilonzor, created_by: uAdmin, created_at: now },
      { type: 'teacher', full_name: 'Mohira Qodirova', role_title: 'Lead Frontend Developer', bio: 'React, TypeScript va dizayn tizimlari bo‘yicha 6 yillik tajribaga ega ustoz.', video_url: '', photo_url: '/assets/real-frontend.jpg', branch_id: bYunusobod, created_by: uAdmin, created_at: now },
      { type: 'teacher', full_name: 'Bekzod Hamidov', role_title: 'AI & Python Mentor', bio: 'Data engineering, FastAPI va LLM loyihalari bo‘yicha amaliyotchi mutaxassis.', video_url: '', photo_url: '/assets/real-python.jpg', branch_id: bSergeli, created_by: uSuper, created_at: now },
      { type: 'support_teacher', full_name: 'Diyorbek Usmonov', role_title: 'Backend Support Teacher', bio: 'Har kuni amaliyot soatlarida o‘quvchilarning kodlarini ko‘rib chiqadi va uy vazifalarida yordam beradi.', video_url: '', photo_url: '/assets/real-support.jpg', branch_id: bChilonzor, created_by: uAdmin, created_at: now },
      { type: 'support_teacher', full_name: 'Kamola Nazarova', role_title: 'Frontend Support Teacher', bio: 'CSS layout, JavaScript va React loyihalarida individual ko‘mak ko‘rsatadi.', video_url: '', photo_url: '/assets/real-support.jpg', branch_id: bYunusobod, created_by: uAdmin, created_at: now },
      { type: 'interview', full_name: 'Shohruh Ismoilov — 6 oyda ishga joylashdi', role_title: 'Junior Node.js Developer', bio: 'Kursni bitirib, mahalliy fintech kompaniyasida to‘lov tizimlari jamoasiga qo‘shildi.', video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', photo_url: '/assets/real-interview.jpg', branch_id: bChilonzor, created_by: uAdmin, created_at: now },
      { type: 'interview', full_name: 'Ziyoda Abdullayeva — 0 dan Frontendga', role_title: 'Middle Frontend Engineer', bio: 'Hech qanday tajribasiz boshlab, 7 oyda real loyiha bilan xalqaro jamoaga kirdi.', video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', photo_url: '/assets/real-interview.jpg', branch_id: bYunusobod, created_by: uAdmin, created_at: now },
    ],
  });
  const [t1, t2, t3, st1, st2] = team.map((x) => x.id);

  // 5. Guruhlar
  const groups = await supabaseRest('groups_list', 'POST', {
    body: [
      { name: 'BE-104 Node.js Pro', course_id: cBackend, branch_id: bChilonzor, teacher_id: t1, support_teacher_id: st1, schedule: 'Du-Cho-Ju 18:30 - 20:30', room: '204-xona', max_students: 18, status: 'active', created_by: uAdmin, created_at: now },
      { name: 'FE-201 React Start', course_id: cFrontend, branch_id: bYunusobod, teacher_id: t2, support_teacher_id: st2, schedule: 'Se-Pa-Sh 15:00 - 17:00', room: '108-xona', max_students: 20, status: 'active', created_by: uAdmin, created_at: now },
      { name: 'PY-302 AI Bootcamp', course_id: cPython, branch_id: bSergeli, teacher_id: t3, support_teacher_id: st1, schedule: 'Du-Cho-Ju 14:00 - 16:00', room: '301-xona', max_students: 16, status: 'planned', created_by: uSuper, created_at: now },
    ],
  });
  const [g1, g2, g3] = groups.map((g) => g.id);

  // 6. O'quvchilar
  const students = await supabaseRest('students', 'POST', {
    body: [
      { first_name: 'Ulug‘bek', last_name: 'Soliyev', age: 21, phone: '+998 93 555 11 22', branch_id: bChilonzor, course_id: cBackend, group_id: g1, status: 'active', notes: 'Kechki guruhda o‘qiyapti', registered_by: uReg, created_at: now },
      { first_name: 'Madina', last_name: 'Xolmatova', age: 19, phone: '+998 94 444 22 33', branch_id: bChilonzor, course_id: cBackend, group_id: g1, status: 'active', notes: 'A‘lo natija ko‘rsatmoqda', registered_by: uReg, created_at: now },
      { first_name: 'Oybek', last_name: 'Mirzayev', age: 24, phone: '+998 97 333 44 55', branch_id: bYunusobod, course_id: cFrontend, group_id: g2, status: 'active', notes: 'Portfel loyiha boshladi', registered_by: uReg, created_at: now },
      { first_name: 'Sevara', last_name: 'Bahromova', age: 18, phone: '+998 99 222 55 66', branch_id: bSergeli, course_id: cPython, group_id: g3, status: 'active', notes: 'AI yo‘nalishiga qiziqadi', registered_by: uReg, created_at: now },
      { first_name: 'Bobur', last_name: 'Shukurov', age: 20, phone: '+998 91 111 77 88', branch_id: bChilonzor, course_id: cFlutter, group_id: null, status: 'lead', notes: 'Saytdan ariza qoldirdi', registered_by: null, created_at: now },
    ],
  });
  const [s1, s2, s3] = students.map((s) => s.id);

  // 7. To'lovlar
  await supabaseRest('payments', 'POST', {
    body: [
      { receipt_number: 'CHK-2026-0001', student_id: s1, amount: 1400000, method: 'karta', payment_month: '2026-12', paid_at: '2026-12-18 14:25:10', notes: 'Dekabr oyi uchun to‘liq to‘lov', receipt_file_url: '', status: 'confirmed', cashier_id: uKassir, created_at: now },
      { receipt_number: 'CHK-2026-0002', student_id: s2, amount: 1400000, method: 'naqt', payment_month: '2026-12', paid_at: '2026-12-18 17:40:05', notes: 'Kassada naqt to‘landi', receipt_file_url: '', status: 'confirmed', cashier_id: uKassir, created_at: now },
      { receipt_number: 'CHK-2026-0003', student_id: s3, amount: 600000, method: 'karta', payment_month: '2026-12', paid_at: '2026-12-19 10:15:32', notes: 'Qisman to‘lov (qoldiq: 600 000 so‘m)', receipt_file_url: '', status: 'confirmed', cashier_id: uKassir, created_at: now },
    ],
  });

  // 8. Sayt kartalari
  await supabaseRest('site_cards', 'POST', {
    body: [
      { section: 'features', title: 'Real loyihalar va Payment tizimi', subtitle: 'Har bir o‘quvchi haqiqiy backend, auth va to‘lov tizimlarini o‘zi yozadi.', badge: 'Amaliyot 80%', image_url: '/assets/real-backend.jpg', link_url: '#kurslar', branch_id: null, sort_order: 1, created_by: uAdmin, created_at: now },
      { section: 'features', title: 'Har kuni Support Teacher yordami', subtitle: 'Darsdan tashqari coworking va individual mentorlik orqali tez o‘sish.', badge: 'Mentorlik', image_url: '/assets/real-support.jpg', link_url: '#jamoa', branch_id: null, sort_order: 2, created_by: uAdmin, created_at: now },
      { section: 'features', title: 'Ishga joylashish va Intervyu tayyorlov', subtitle: 'Bitiruvchilar bilan real suhbatlar, CV va portfel tekshiruvi.', badge: 'Karyera', image_url: '/assets/real-interview.jpg', link_url: '#intervyu', branch_id: null, sort_order: 3, created_by: uAdmin, created_at: now },
      { section: 'gallery', title: 'Zamonaviy o‘quv xonalarimiz', subtitle: 'Qulay kompyuterlar, yuqori tezlikdagi internet va jamoaviy muhit.', badge: 'Markaz', image_url: '/assets/real-frontend.jpg', link_url: '#royxat', branch_id: null, sort_order: 4, created_by: uAdmin, created_at: now },
      { section: 'branch_highlight', title: 'Chilonzor filiali — Yangi Backend laboratoriya', subtitle: 'Bunyodkor ko‘chasi 15-uyda yangi 204-xona va kechki coworking ishga tushdi.', badge: 'Chilonzor', image_url: '/assets/real-branch.jpg', link_url: '#royxat', branch_id: bChilonzor, sort_order: 1, created_by: uMenejer, created_at: now },
    ],
  });

  console.log('Supabase demo ma’lumotlari muvaffaqiyatli yuklandi!');
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
