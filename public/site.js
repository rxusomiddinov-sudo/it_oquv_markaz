function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function money(num) {
  return Number(num || 0).toLocaleString('uz-UZ').replace(/,/g, ' ') + ' so‘m';
}

let allSiteCards = [];
let activeBranchFilter = 'all';

function renderCards() {
  const grid = document.getElementById('cardsGrid');
  const filtered = allSiteCards.filter((card) => {
    if (activeBranchFilter === 'all') return true;
    if (activeBranchFilter === 'global') return !card.branch_id;
    return String(card.branch_id) === String(activeBranchFilter);
  });

  if (!filtered.length) {
    grid.innerHTML = '<div class="card"><div class="card-body"><p class="card-text">Bu filial bo‘yicha hozircha karta yuklanmagan.</p></div></div>';
    return;
  }

  const sectionLabels = {
    hero: 'Hero',
    features: 'Afzallik',
    courses_promo: 'Kurs promo',
    gallery: 'Galereya',
    branch_highlight: 'Filial bo‘limi',
  };

  grid.innerHTML = filtered
    .map(
      (c) => `
      <article class="card">
        <img class="card-img" src="${esc(c.image_url || '/assets/real-backend.jpg')}" alt="${esc(c.title)}" />
        <div class="card-body">
          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            <span class="badge badge-blue">${esc(c.badge || sectionLabels[c.section] || c.section)}</span>
            ${c.branch_name ? `<span class="badge badge-green">${esc(c.branch_name)}</span>` : '<span class="badge badge-slate">Umumiy sayt</span>'}
          </div>
          <h3 class="card-title">${esc(c.title)}</h3>
          <p class="card-text">${esc(c.subtitle)}</p>
        </div>
      </article>
    `
    )
    .join('');
}

function renderTeamCards(containerId, items, defaultImg, badgeText, badgeClass) {
  const el = document.getElementById(containerId);
  if (!items.length) {
    el.innerHTML = '<div class="card"><div class="card-body"><p class="card-text">Hozircha ma‘lumot yuklanmagan.</p></div></div>';
    return;
  }

  el.innerHTML = items
    .map(
      (item) => `
      <article class="card">
        <img class="card-img" src="${esc(item.photo_url || defaultImg)}" alt="${esc(item.full_name)}" />
        <div class="card-body">
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <span class="badge ${badgeClass}">${esc(badgeText)}</span>
            ${item.branch_name ? `<span class="badge badge-slate">${esc(item.branch_name)}</span>` : ''}
          </div>
          <h3 class="card-title">${esc(item.full_name)}</h3>
          <div style="font-size:0.86rem; font-weight:600; color:#2563eb;">${esc(item.role_title)}</div>
          <p class="card-text">${esc(item.bio)}</p>
          ${
            item.video_url
              ? `<a href="${esc(item.video_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm" style="margin-top:6px;">${icon('play', 14)} Videoni ko‘rish</a>`
              : ''
          }
        </div>
      </article>
    `
    )
    .join('');
}

async function loadOverview() {
  const res = await fetch('/api/public/overview');
  const data = await res.json();
  if (!data.ok) return;

  // Statistika
  const stats = document.getElementById('heroStats');
  stats.innerHTML = `
    <div class="stat-pill"><strong>${data.stats.students}+</strong><span>O‘quvchilar</span></div>
    <div class="stat-pill"><strong>${data.stats.groups}</strong><span>Faol guruhlar</span></div>
    <div class="stat-pill"><strong>${data.stats.teachers}</strong><span>Mentor &amp; Support</span></div>
    <div class="stat-pill"><strong>${data.stats.branches}</strong><span>Filiallar</span></div>
  `;

  // Filial filtrlari
  allSiteCards = data.siteCards || [];
  const pills = document.getElementById('branchFilterPills');
  pills.innerHTML = [
    `<button class="pill active" data-branch="all">Barchasi</button>`,
    `<button class="pill" data-branch="global">Umumiy</button>`,
    ...data.branches.map((b) => `<button class="pill" data-branch="${b.id}">${esc(b.name)}</button>`),
  ].join('');
  pills.querySelectorAll('.pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      pills.querySelectorAll('.pill').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      activeBranchFilter = btn.dataset.branch;
      renderCards();
    });
  });
  renderCards();

  // Kurslar
  document.getElementById('coursesGrid').innerHTML = data.courses
    .map(
      (c) => `
      <article class="card">
        <div class="card-body">
          <span class="badge badge-blue">${esc(c.level)}</span>
          <h3 class="card-title">${esc(c.name)}</h3>
          <p class="card-text">${esc(c.description)}</p>
          <div class="meta-line" style="font-size:0.84rem; color:#475569;">${icon('clock', 14)} Davomiyligi: <strong>${c.duration_months} oy</strong></div>
          <div class="price-row">
            <span class="price-value">${money(c.monthly_price)}</span>
            <span style="font-size:0.78rem; color:#64748b;">/ oy</span>
          </div>
        </div>
      </article>
    `
    )
    .join('');

  // Guruhlar
  document.getElementById('groupsGrid').innerHTML = data.groups
    .map(
      (g) => `
      <article class="card">
        <div class="card-body">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="badge ${g.status === 'active' ? 'badge-green' : 'badge-amber'}">${g.status === 'active' ? 'Faol' : 'Yangi ochiladi'}</span>
            <span style="font-size:0.8rem; color:#64748b;">${g.student_count}/${g.max_students} o‘quvchi</span>
          </div>
          <h3 class="card-title">${esc(g.name)}</h3>
          <div class="meta-line" style="font-size:0.88rem; color:#334155;">${icon('book-open', 14)} ${esc(g.course_name)}</div>
          <div class="meta-line" style="font-size:0.86rem; color:#64748b;">${icon('map-pin', 14)} ${esc(g.branch_name)} • ${esc(g.room || 'Xona')}</div>
          <div class="meta-line" style="font-size:0.86rem; color:#64748b;">${icon('calendar', 14)} ${esc(g.schedule || 'Belgilanmoqda')}</div>
          <div class="meta-line" style="font-size:0.86rem; color:#475569;">${icon('user-check', 14)} Ustoz: <strong>${esc(g.teacher_name || 'Tayinlanmoqda')}</strong></div>
        </div>
      </article>
    `
    )
    .join('');

  // Jamoa & Intervyu
  renderTeamCards('teachersGrid', data.teachers, '/assets/real-backend.jpg', 'Teacher', 'badge-blue');
  renderTeamCards('supportTeachersGrid', data.supportTeachers, '/assets/real-support.jpg', 'Support Teacher', 'badge-green');
  renderTeamCards('interviewsGrid', data.interviews, '/assets/real-interview.jpg', 'Intervyu', 'badge-red');

  // Ro'yxatdan o'tish selectlari
  document.getElementById('regBranch').innerHTML = data.branches
    .map((b) => `<option value="${b.id}">${esc(b.name)}</option>`)
    .join('');
  document.getElementById('regCourse').innerHTML = data.courses
    .map((c) => `<option value="${c.id}">${esc(c.name)} — ${money(c.monthly_price)}</option>`)
    .join('');

  document.getElementById('branchesContactList').innerHTML = data.branches
    .map(
      (b) => `
      <div style="background:rgba(255,255,255,0.06); border:1px solid rgba(148,163,184,0.2); border-radius:12px; padding:12px 14px;">
        <div class="meta-line" style="font-weight:700; color:#fff;">${icon('map-pin', 14)} ${esc(b.name)}</div>
        <div style="font-size:0.85rem; color:#cbd5e1;">${esc(b.address)}</div>
        <div class="meta-line" style="font-size:0.83rem; color:#7dd3fc;">${icon('phone', 13)} ${esc(b.phone)}</div>
      </div>
    `
    )
    .join('');
}

document.getElementById('publicRegisterForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const feedback = document.getElementById('regFeedback');
  feedback.innerHTML = '';

  const payload = {
    first_name: document.getElementById('regFirstName').value.trim(),
    last_name: document.getElementById('regLastName').value.trim(),
    age: Number(document.getElementById('regAge').value),
    phone: document.getElementById('regPhone').value.trim(),
    branch_id: Number(document.getElementById('regBranch').value) || null,
    course_id: Number(document.getElementById('regCourse').value) || null,
    notes: document.getElementById('regNotes').value.trim(),
  };

  try {
    const res = await fetch('/api/public/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      feedback.innerHTML = `<div class="alert alert-error">${esc(data.error || 'Xatolik yuz berdi')}</div>`;
      return;
    }
    feedback.innerHTML = `<div class="alert alert-success meta-line">${icon('check-circle', 16)} ${esc(data.message)}</div>`;
    e.target.reset();
  } catch {
    feedback.innerHTML = '<div class="alert alert-error">Server bilan aloqa xatoligi</div>';
  }
});

if (typeof hydrateIcons === 'function') hydrateIcons();
loadOverview();
