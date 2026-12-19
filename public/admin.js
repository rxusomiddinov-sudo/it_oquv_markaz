const state = {
  user: null,
  activeTab: 'dashboard',
  branches: [],
  courses: [],
  team: [],
  groups: [],
  students: [],
  selectedStudent: null,
  cashierMethod: 'naqt',
  teamFilter: 'all',
};

const ROLE_BADGE = {
  superadmin: 'badge-red',
  admin: 'badge-blue',
  menejer: 'badge-amber',
  registrator: 'badge-green',
  kassir: 'badge-slate',
};

const SECTION_LABELS = {
  hero: 'Hero banner',
  features: 'Afzalliklar',
  courses_promo: 'Kurs promo',
  gallery: 'Galereya',
  branch_highlight: 'Filial bo‘limi',
};

const TEAM_LABELS = {
  teacher: 'Teacher',
  support_teacher: 'Support Teacher',
  interview: 'Interview',
};

const NAV_ITEMS = [
  { id: 'dashboard', icon: 'layout-dashboard', label: 'Boshqaruv paneli', roles: ['superadmin', 'admin', 'menejer', 'registrator', 'kassir'] },
  { id: 'cashier', icon: 'banknote', label: 'Kassa (To‘lov olish)', roles: ['superadmin', 'registrator', 'kassir'] },
  { id: 'payments', icon: 'receipt', label: 'To‘lovlar tarixi', roles: ['superadmin', 'registrator', 'kassir'] },
  { id: 'students', icon: 'graduation-cap', label: 'O‘quvchilar', roles: ['superadmin', 'admin', 'registrator', 'kassir'] },
  { id: 'courses', icon: 'tag', label: 'Kurslar va Narxlar', roles: ['superadmin', 'registrator'] },
  { id: 'groups', icon: 'users', label: 'Guruhlar', roles: ['superadmin', 'admin'] },
  { id: 'cards', icon: 'image', label: 'Sayt kartalari & Rasm', roles: ['superadmin', 'admin', 'menejer'] },
  { id: 'team', icon: 'video', label: 'Teacher / Support / Intervyu', roles: ['superadmin', 'admin'] },
  { id: 'users', icon: 'shield', label: 'Xodimlar & Filiallar', roles: ['superadmin'] },
  { id: 'sessions', icon: 'key', label: 'Saqlangan Loginlar', roles: ['superadmin', 'admin', 'menejer', 'registrator', 'kassir'] },
];

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function money(n) {
  return Number(n || 0).toLocaleString('uz-UZ').replace(/,/g, ' ') + ' so‘m';
}

function toast(msg, type = 'ok') {
  const root = document.getElementById('toastRoot');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({ ok: false, error: 'Server javobi noto‘g‘ri' }));
  if (!res.ok) {
    throw new Error(data.error || `Xatolik (${res.status})`);
  }
  return data;
}

function openModal(title, html) {
  document.getElementById('modalTitle').textContent = title;
  document.getElementById('modalBody').innerHTML = html;
  document.getElementById('modalBackdrop').classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modalBackdrop').classList.add('hidden');
  document.getElementById('modalBody').innerHTML = '';
}

document.getElementById('modalCloseBtn').addEventListener('click', closeModal);
document.getElementById('modalBackdrop').addEventListener('click', (e) => {
  if (e.target.id === 'modalBackdrop') closeModal();
});

document.getElementById('mobileMenuBtn').addEventListener('click', () => {
  document.getElementById('sidebar').classList.toggle('open');
});

// Faylni base64 qilib serverga yuklash
async function uploadFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await api('/api/upload', {
          method: 'POST',
          body: JSON.stringify({ dataUrl: reader.result, filename: file.name }),
        });
        resolve(res.url);
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(new Error('Faylni o‘qib bo‘lmadi'));
    reader.readAsDataURL(file);
  });
}

// ===== AUTH & BOOT =====
document.querySelectorAll('.demo-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    document.getElementById('loginUsername').value = chip.dataset.u;
    document.getElementById('loginPassword').value = chip.dataset.p;
  });
});

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errBox = document.getElementById('loginError');
  errBox.innerHTML = '';
  try {
    const data = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        username: document.getElementById('loginUsername').value.trim(),
        password: document.getElementById('loginPassword').value,
        rememberMe: document.getElementById('loginRemember').checked,
      }),
    });
    state.user = data.user;
    state.activeTab = state.user.role === 'kassir' ? 'cashier' : 'dashboard';
    await enterApp();
    toast(`Xush kelibsiz, ${state.user.full_name}!`);
  } catch (err) {
    errBox.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
  }
});

document.getElementById('logoutBtn').addEventListener('click', async () => {
  try {
    await api('/api/auth/logout', { method: 'POST' });
  } catch {
    // ignore
  }
  state.user = null;
  document.getElementById('appShell').classList.add('hidden');
  document.getElementById('loginView').classList.remove('hidden');
  toast('Tizimdan chiqdingiz');
});

async function loadCommonRefs() {
  const [b, c] = await Promise.all([api('/api/branches'), api('/api/courses')]);
  state.branches = b.branches || [];
  state.courses = c.courses || [];
}

async function enterApp() {
  document.getElementById('loginView').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');
  await loadCommonRefs();
  renderSidebar();
  await renderActiveTab();
}

function renderSidebar() {
  const u = state.user;
  document.getElementById('sidebarUserPill').innerHTML = `
    <div class="u-name">${esc(u.full_name)}</div>
    <div class="u-meta">
      <span class="badge ${ROLE_BADGE[u.role] || 'badge-slate'}">${esc(u.role_label)}</span>
      ${u.branch_name ? `<span class="badge badge-green">${esc(u.branch_name)}</span>` : ''}
    </div>
    <div style="font-size:0.74rem; color:#94a3b8; margin-top:6px;">Login: @${esc(u.username)}</div>
  `;

  const allowed = NAV_ITEMS.filter((item) => item.roles.includes(u.role));
  const menu = document.getElementById('navMenu');
  menu.innerHTML = allowed
    .map(
      (item) => `
      <button type="button" class="nav-item ${state.activeTab === item.id ? 'active' : ''}" data-tab="${item.id}">
        ${icon(item.icon, 17)}
        <span>${esc(item.label)}</span>
      </button>
    `
    )
    .join('');

  menu.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeTab = btn.dataset.tab;
      document.getElementById('sidebar').classList.remove('open');
      renderSidebar();
      renderActiveTab();
    });
  });
}

function setHeader(title, subtitle, actionsHtml = '') {
  document.getElementById('pageTitle').textContent = title;
  document.getElementById('pageSubtitle').textContent = subtitle;
  document.getElementById('topbarActions').innerHTML = actionsHtml;
}

async function renderActiveTab() {
  const main = document.getElementById('mainContent');
  main.innerHTML = '<div class="panel">Yuklanmoqda...</div>';
  try {
    switch (state.activeTab) {
      case 'dashboard': await renderDashboard(main); break;
      case 'cashier': await renderCashier(main); break;
      case 'payments': await renderPayments(main); break;
      case 'students': await renderStudents(main); break;
      case 'courses': await renderCourses(main); break;
      case 'groups': await renderGroups(main); break;
      case 'cards': await renderCardsTab(main); break;
      case 'team': await renderTeamTab(main); break;
      case 'users': await renderUsersTab(main); break;
      case 'sessions': await renderSessionsTab(main); break;
      default: await renderDashboard(main);
    }
  } catch (err) {
    main.innerHTML = `<div class="panel"><div class="alert alert-error">${esc(err.message)}</div></div>`;
  }
}

// ===== 1. DASHBOARD =====
async function renderDashboard(main) {
  const u = state.user;
  setHeader(
    'Boshqaruv paneli',
    `${u.role_label} sifatida tizimdasiz${u.branch_name ? ' • ' + u.branch_name : ''}`,
    `<span class="badge badge-green">Session saqlangan</span>`
  );

  const data = await api('/api/dashboard');
  const s = data.stats;

  const kpis = [
    `<div class="kpi-card"><div class="kpi-label">Jami o‘quvchilar</div><div class="kpi-value">${s.totalStudents}</div><div class="kpi-sub">${s.activeStudents} faol • ${s.leadStudents} yangi ariza</div></div>`,
    `<div class="kpi-card"><div class="kpi-label">Guruhlar</div><div class="kpi-value">${s.totalGroups}</div><div class="kpi-sub">${s.totalBranches} ta filial bo‘yicha</div></div>`,
    `<div class="kpi-card"><div class="kpi-label">Sayt kartalari</div><div class="kpi-value">${s.totalCards}</div><div class="kpi-sub">${u.role === 'menejer' ? 'Faqat sizning filialingiz' : 'Barcha bo‘limlar'}</div></div>`,
    s.revenue
      ? `<div class="kpi-card"><div class="kpi-label">Jami tushum</div><div class="kpi-value" style="color:var(--success);">${money(s.revenue.total_revenue)}</div><div class="kpi-sub">Naqt: ${money(s.revenue.cash_total)} • Karta: ${money(s.revenue.card_total)}</div></div>`
      : `<div class="kpi-card"><div class="kpi-label">Teacher / Support / Intervyu</div><div class="kpi-value">${s.totalTeam}</div><div class="kpi-sub">SuperAdmin panelida ham ko‘rinadi</div></div>`,
  ];

  const expText = u.expires_at ? new Date(u.expires_at).toLocaleString('uz-UZ') : '—';

  main.innerHTML = `
    <div class="kpi-grid">${kpis.join('')}</div>

    <div class="panel">
      <div class="panel-head">
        <h3 class="meta-line">${icon('lock', 17)} Login saqlash (Session) holati</h3>
        <button class="btn btn-outline btn-sm" id="goSessionsBtn">Faol sessionlarni ko‘rish</button>
      </div>
      <div style="display:grid; gap:8px; font-size:0.9rem; color:#334155;">
        <div>• Joriy foydalanuvchi: <strong>${esc(u.full_name)}</strong> (<code>@${esc(u.username)}</code>) — Rol: <strong>${esc(u.role_label)}</strong></div>
        <div>• Session muddati: <strong>${esc(expText)}</strong> (sahifani yangilasangiz yoki serverni qayta ishga tushirsangiz ham login saqlanib qoladi!)</div>
        <div>• Himoya: <code>HttpOnly; SameSite=Lax</code> cookie + bazada <code>SHA-256</code> token xeshi + <code>scrypt</code> parol xeshi.</div>
      </div>
    </div>

    ${
      data.recentPayments && data.recentPayments.length
        ? `
      <div class="panel">
        <div class="panel-head">
          <h3>Oxirgi tasdiqlangan to‘lovlar</h3>
          <button class="btn btn-primary btn-sm" id="goCashierBtn">+ Yangi to‘lov olish</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>Chek</th><th>O‘quvchi</th><th>Summa</th><th>Usul</th><th>Sana &amp; Soat</th><th>Kassir</th></tr>
            </thead>
            <tbody>
              ${data.recentPayments
                .map(
                  (p) => `
                  <tr>
                    <td><strong>${esc(p.receipt_number)}</strong></td>
                    <td>${esc(p.student_name)}<br><small style="color:var(--muted)">${esc(p.student_phone)}</small></td>
                    <td><strong>${money(p.amount)}</strong></td>
                    <td><span class="badge ${p.method === 'naqt' ? 'badge-green' : 'badge-blue'}">${p.method === 'naqt' ? 'Naqt' : 'Karta'}</span></td>
                    <td>${esc(p.paid_at)}</td>
                    <td>${esc(p.cashier_name || '—')}</td>
                  </tr>
                `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>`
        : ''
    }
  `;

  document.getElementById('goSessionsBtn')?.addEventListener('click', () => {
    state.activeTab = 'sessions';
    renderSidebar();
    renderActiveTab();
  });
  document.getElementById('goCashierBtn')?.addEventListener('click', () => {
    state.activeTab = 'cashier';
    renderSidebar();
    renderActiveTab();
  });
}

// ===== 2. KASSIR / TO'LOV OLISH =====
async function renderCashier(main) {
  setHeader(
    'Kassa — To‘lovni tasdiqlash',
    'O‘quvchini toping, naqt yoki karta ekanini belgilang va chek biriktiring'
  );

  const studentsData = await api('/api/students');
  state.students = studentsData.students || [];

  main.innerHTML = `
    <div class="cashier-grid">
      <div class="panel">
        <div class="panel-head">
          <h3>1. O‘quvchini topish</h3>
          <span class="badge badge-blue">${state.students.length} ta o‘quvchi</span>
        </div>
        <input class="input" id="cashierSearch" placeholder="Ism, familya yoki telefon raqami bo‘yicha qidiring..." />
        <div class="student-result-list" id="cashierStudentList"></div>
      </div>

      <div class="panel" id="cashierFormPanel">
        <h3>2. To‘lov ma‘lumotlari va chek</h3>
        <div id="cashierSelectedBox" style="margin-top:12px;">
          <div style="padding:26px; text-align:center; color:var(--muted); border:2px dashed var(--border); border-radius:12px;" class="meta-line">
            ${icon('arrow-left', 16)} Chap tomondan o‘quvchini tanlang
          </div>
        </div>
      </div>
    </div>
  `;

  const renderPickList = (query = '') => {
    const q = query.trim().toLowerCase();
    const filtered = state.students.filter(
      (s) =>
        !q ||
        `${s.first_name} ${s.last_name}`.toLowerCase().includes(q) ||
        (s.phone || '').toLowerCase().includes(q)
    );
    const list = document.getElementById('cashierStudentList');
    if (!filtered.length) {
      list.innerHTML = '<div style="padding:16px; color:var(--muted); text-align:center;">O‘quvchi topilmadi</div>';
      return;
    }
    list.innerHTML = filtered
      .map(
        (s) => `
        <div class="student-pick ${state.selectedStudent?.id === s.id ? 'selected' : ''}" data-id="${s.id}">
          <div>
            <strong>${esc(s.first_name)} ${esc(s.last_name)}</strong> <small style="color:var(--muted);">(${s.age} yosh)</small>
            <div style="font-size:0.82rem; color:#475569;">${esc(s.phone)} • ${esc(s.course_name || 'Kurs tanlanmagan')}</div>
          </div>
          <div style="text-align:right;">
            <span class="badge ${s.total_paid > 0 ? 'badge-green' : 'badge-amber'}">${money(s.total_paid)}</span>
            <div style="font-size:0.74rem; color:var(--muted); margin-top:3px;">${s.payment_count} ta chek</div>
          </div>
        </div>
      `
      )
      .join('');

    list.querySelectorAll('.student-pick').forEach((el) => {
      el.addEventListener('click', () => {
        state.selectedStudent = state.students.find((x) => x.id === Number(el.dataset.id));
        renderPickList(document.getElementById('cashierSearch').value);
        renderCashierForm();
      });
    });
  };

  const renderCashierForm = () => {
    const box = document.getElementById('cashierSelectedBox');
    const st = state.selectedStudent;
    if (!st) return;

    const currentMonth = new Date().toISOString().slice(0, 7);
    const suggested = st.course_price || 1000000;

    box.innerHTML = `
      <div style="background:#f8fafc; border:1px solid var(--border); border-radius:12px; padding:14px; margin-bottom:16px;">
        <div style="display:flex; justify-content:space-between; align-items:start; gap:10px;">
          <div>
            <div style="font-size:1.08rem; font-weight:800;">${esc(st.first_name)} ${esc(st.last_name)}</div>
            <div class="meta-line" style="font-size:0.86rem; color:#475569;">${icon('phone', 13)} ${esc(st.phone)} • ${icon('cake', 13)} ${st.age} yosh</div>
            <div class="meta-line" style="font-size:0.84rem; color:#475569;">${icon('book-open', 13)} ${esc(st.course_name || '—')} • ${icon('users', 13)} ${esc(st.group_name || 'Guruhsiz')}</div>
          </div>
          <button type="button" class="btn btn-outline btn-sm" id="viewStudentReceiptsBtn">Cheklari (${st.payment_count})</button>
        </div>
        <div style="margin-top:8px; font-size:0.84rem; display:flex; gap:14px; flex-wrap:wrap;">
          <span>Kurs narxi: <strong>${money(st.course_price || 0)}</strong></span>
          <span>Jami to‘lagan: <strong style="color:var(--success);">${money(st.total_paid)}</strong></span>
        </div>
      </div>

      <form id="confirmPaymentForm" style="display:grid; gap:14px;">
        <div class="field">
          <label>To‘lov usuli *</label>
          <div class="method-toggle">
            <button type="button" class="method-btn naqt ${state.cashierMethod === 'naqt' ? 'active' : ''}" data-m="naqt">${icon('banknote', 17)} Naqt</button>
            <button type="button" class="method-btn karta ${state.cashierMethod === 'karta' ? 'active' : ''}" data-m="karta">${icon('credit-card', 17)} Karta</button>
          </div>
        </div>

        <div class="form-grid">
          <div class="field">
            <label for="payAmount">To‘lov summasi (so‘m) *</label>
            <input class="input" id="payAmount" type="number" min="1000" step="1000" required value="${suggested}" />
          </div>
          <div class="field">
            <label for="payMonth">Qaysi oy uchun</label>
            <input class="input" id="payMonth" type="month" value="${currentMonth}" />
          </div>
        </div>

        <div class="field">
          <label for="payReceiptFile">Chek rasmi / PDF biriktirish (ixtiyoriy)</label>
          <input class="input" id="payReceiptFile" type="file" accept="image/*,application/pdf" />
        </div>

        <div class="field">
          <label for="payNotes">Izoh (ixtiyoriy)</label>
          <input class="input" id="payNotes" placeholder="Masalan: To‘liq oy uchun, yoki karta oxirgi 4 raqami" />
        </div>

        <div class="meta-line" style="font-size:0.8rem; color:var(--muted); background:#f1f5f9; padding:10px 12px; border-radius:9px;">
          ${icon('clock', 14)} <span>Aniq sana/soat, kassir (<strong>${esc(state.user.full_name)}</strong>) va noyob chek raqami avtomatik yoziladi.</span>
        </div>

        <button type="submit" class="btn btn-success" style="width:100%; padding:13px; font-size:1rem;">
          ${icon('check', 18)} To‘lovni tasdiqlash va Chek yaratish
        </button>
      </form>
    `;

    box.querySelectorAll('.method-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.cashierMethod = btn.dataset.m;
        box.querySelectorAll('.method-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    document.getElementById('viewStudentReceiptsBtn').addEventListener('click', () => openStudentProfileModal(st.id));

    document.getElementById('confirmPaymentForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        let receipt_file_url = '';
        const fileInput = document.getElementById('payReceiptFile');
        if (fileInput.files && fileInput.files[0]) {
          receipt_file_url = await uploadFile(fileInput.files[0]);
        }
        const res = await api('/api/payments', {
          method: 'POST',
          body: JSON.stringify({
            student_id: st.id,
            amount: Number(document.getElementById('payAmount').value),
            method: state.cashierMethod,
            payment_month: document.getElementById('payMonth').value,
            notes: document.getElementById('payNotes').value.trim(),
            receipt_file_url,
          }),
        });
        toast(res.message);
        const refreshed = await api('/api/students');
        state.students = refreshed.students || [];
        state.selectedStudent = state.students.find((x) => x.id === st.id) || null;
        renderPickList(document.getElementById('cashierSearch').value);
        renderCashierForm();
        await openReceiptModal(res.payment.id);
      } catch (err) {
        toast(err.message, 'err');
      }
    });
  };

  document.getElementById('cashierSearch').addEventListener('input', (e) => renderPickList(e.target.value));
  renderPickList();
  if (state.selectedStudent) renderCashierForm();
}

// ===== CHEK MODAL =====
async function openReceiptModal(paymentId) {
  const data = await api(`/api/payments/${paymentId}/receipt`);
  const r = data.receipt;

  openModal(
    `Chek — ${r.receipt_number}`,
    `
      <div class="receipt-paper" id="receiptPrintArea">
        <div class="receipt-brand">
          <h3>NextCode IT Academy</h3>
          <div style="font-size:0.84rem; color:#475569;">${esc(r.branch_name || 'Asosiy filial')}</div>
          <div style="font-size:0.78rem; color:#64748b;">${esc(r.branch_address || '')}</div>
          <div style="margin-top:8px;"><span class="badge badge-green">TO‘LOV TASDIQLANDI</span></div>
        </div>
        <div class="receipt-rows">
          <div class="receipt-row"><span>Chek raqami:</span><strong>${esc(r.receipt_number)}</strong></div>
          <div class="receipt-row"><span>O‘quvchi:</span><strong>${esc(r.first_name)} ${esc(r.last_name)}</strong></div>
          <div class="receipt-row"><span>Telefon:</span><span>${esc(r.student_phone)}</span></div>
          <div class="receipt-row"><span>Kurs / Guruh:</span><span>${esc(r.course_name || '—')} ${r.group_name ? '/ ' + esc(r.group_name) : ''}</span></div>
          <div class="receipt-row"><span>To‘lov oyi:</span><span>${esc(r.payment_month || '—')}</span></div>
          <div class="receipt-row"><span>To‘lov turi:</span><strong class="meta-line">${r.method === 'naqt' ? icon('banknote', 14) + ' Naqt' : icon('credit-card', 14) + ' Karta'}</strong></div>
          <div class="receipt-row"><span>Sana va soat:</span><strong>${esc(r.paid_at)}</strong></div>
          <div class="receipt-row"><span>Kassir:</span><span>${esc(r.cashier_name || '—')}</span></div>
          ${r.notes ? `<div class="receipt-row"><span>Izoh:</span><span>${esc(r.notes)}</span></div>` : ''}
        </div>
        <div class="receipt-total">
          <span>JAMI:</span>
          <span>${money(r.amount)}</span>
        </div>
        <div style="text-align:center; font-size:0.76rem; color:#64748b; margin-top:14px;">
          Xaridingiz / ta‘limingiz uchun rahmat! Ushbu chek tizimda saqlangan.
        </div>
      </div>

      ${
        r.receipt_file_url
          ? `<div style="margin-top:14px;"><a href="${esc(r.receipt_file_url)}" target="_blank" class="btn btn-outline btn-sm">${icon('paperclip', 14)} Yuklangan chek faylini ochish</a></div>`
          : ''
      }

      <div style="display:flex; gap:10px; margin-top:16px;">
        <button type="button" class="btn btn-primary" style="flex:1;" onclick="window.print()">${icon('printer', 16)} Chop etish (Print)</button>
        <button type="button" class="btn btn-outline" id="attachReceiptLaterBtn">${icon('paperclip', 15)} Chek fayl biriktirish</button>
      </div>
      <input type="file" id="attachReceiptLaterInput" accept="image/*,application/pdf" class="hidden" />
    `
  );

  document.getElementById('attachReceiptLaterBtn').addEventListener('click', () => {
    document.getElementById('attachReceiptLaterInput').click();
  });
  document.getElementById('attachReceiptLaterInput').addEventListener('change', async (e) => {
    if (!e.target.files[0]) return;
    try {
      const url = await uploadFile(e.target.files[0]);
      await api(`/api/payments/${r.id}/receipt`, {
        method: 'PATCH',
        body: JSON.stringify({ receipt_file_url: url }),
      });
      toast('Chek fayli biriktirildi!');
      openReceiptModal(r.id);
    } catch (err) {
      toast(err.message, 'err');
    }
  });
}

// ===== 3. TO'LOVLAR TARIXI =====
async function renderPayments(main) {
  setHeader(
    'To‘lovlar tarixi (Payment Ledger)',
    'Kim, soat nechida, qanday usulda to‘lagani va barcha cheklar',
    `<button class="btn btn-success btn-sm" id="newPayTopBtn">+ Kassa / To‘lov</button>`
  );
  document.getElementById('newPayTopBtn').addEventListener('click', () => {
    state.activeTab = 'cashier';
    renderSidebar();
    renderActiveTab();
  });

  main.innerHTML = `
    <div class="kpi-grid" id="paySummaryGrid"></div>
    <div class="panel">
      <div class="panel-head">
        <div class="toolbar">
          <input class="input" id="paySearch" placeholder="Chek raqami, ism yoki telefon..." style="width:260px;" />
          <select class="select" id="payMethodFilter" style="width:150px;">
            <option value="">Barcha usullar</option>
            <option value="naqt">Naqt</option>
            <option value="karta">Karta</option>
          </select>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Chek raqami</th>
              <th>O‘quvchi</th>
              <th>Summa</th>
              <th>Usul</th>
              <th>Sana va soat</th>
              <th>Kassir</th>
              <th>Chek fayli</th>
              <th>Amal</th>
            </tr>
          </thead>
          <tbody id="paymentsTbody"></tbody>
        </table>
      </div>
    </div>
  `;

  const load = async () => {
    const q = encodeURIComponent(document.getElementById('paySearch').value.trim());
    const m = encodeURIComponent(document.getElementById('payMethodFilter').value);
    const data = await api(`/api/payments?search=${q}&method=${m}`);
    const sum = data.summary;

    document.getElementById('paySummaryGrid').innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Jami tushum</div><div class="kpi-value" style="color:var(--success);">${money(sum.total)}</div></div>
      <div class="kpi-card"><div class="kpi-label">Naqt tushum</div><div class="kpi-value">${money(sum.cash)}</div></div>
      <div class="kpi-card"><div class="kpi-label">Karta tushum</div><div class="kpi-value" style="color:var(--primary);">${money(sum.card)}</div></div>
      <div class="kpi-card"><div class="kpi-label">Tasdiqlangan cheklar</div><div class="kpi-value">${sum.count}</div></div>
    `;

    const tbody = document.getElementById('paymentsTbody');
    if (!data.payments.length) {
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; color:var(--muted); padding:24px;">To‘lovlar topilmadi</td></tr>';
      return;
    }

    tbody.innerHTML = data.payments
      .map(
        (p) => `
        <tr>
          <td><strong>${esc(p.receipt_number)}</strong></td>
          <td>${esc(p.first_name)} ${esc(p.last_name)}<br><small style="color:var(--muted)">${esc(p.student_phone)}</small></td>
          <td><strong>${money(p.amount)}</strong></td>
          <td><span class="badge ${p.method === 'naqt' ? 'badge-green' : 'badge-blue'} meta-line">${p.method === 'naqt' ? icon('banknote', 13) + ' Naqt' : icon('credit-card', 13) + ' Karta'}</span></td>
          <td>${esc(p.paid_at)}</td>
          <td>${esc(p.cashier_name || '—')}</td>
          <td>${p.receipt_file_url ? `<a href="${esc(p.receipt_file_url)}" target="_blank" class="badge badge-blue meta-line">${icon('paperclip', 12)} Ochish</a>` : '<span style="color:var(--muted)">—</span>'}</td>
          <td><button class="btn btn-outline btn-sm" data-receipt="${p.id}">${icon('receipt', 14)} Chek</button></td>
        </tr>
      `
      )
      .join('');

    tbody.querySelectorAll('[data-receipt]').forEach((btn) => {
      btn.addEventListener('click', () => openReceiptModal(Number(btn.dataset.receipt)));
    });
  };

  document.getElementById('paySearch').addEventListener('input', load);
  document.getElementById('payMethodFilter').addEventListener('change', load);
  await load();
}

// ===== 4. O'QUVCHILAR =====
async function renderStudents(main) {
  const canEdit = ['superadmin', 'registrator'].includes(state.user.role);
  const canPay = ['superadmin', 'registrator', 'kassir'].includes(state.user.role);

  setHeader(
    'O‘quvchilar bazasi',
    'Ism, familya, yosh, telefon raqami va biriktirilgan cheklar',
    canEdit ? `<button class="btn btn-primary btn-sm" id="addStudentBtn">+ Yangi o‘quvchi</button>` : ''
  );

  const gData = await api('/api/groups');
  state.groups = gData.groups || [];

  main.innerHTML = `
    <div class="panel">
      <div class="panel-head">
        <div class="toolbar">
          <input class="input" id="studentSearch" placeholder="Ism, familya yoki raqam..." style="width:260px;" />
          <select class="select" id="studentStatusFilter" style="width:150px;">
            <option value="">Barcha status</option>
            <option value="active">Faol</option>
            <option value="lead">Yangi ariza</option>
            <option value="paused">To‘xtatilgan</option>
            <option value="graduated">Bitirgan</option>
          </select>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Ism Familya</th>
              <th>Yoshi</th>
              <th>Telefon</th>
              <th>Kurs / Guruh</th>
              <th>Filial</th>
              <th>To‘lagan</th>
              <th>Status</th>
              <th>Amallar</th>
            </tr>
          </thead>
          <tbody id="studentsTbody"></tbody>
        </table>
      </div>
    </div>
  `;

  const load = async () => {
    const q = encodeURIComponent(document.getElementById('studentSearch').value.trim());
    const st = encodeURIComponent(document.getElementById('studentStatusFilter').value);
    const data = await api(`/api/students?search=${q}&status=${st}`);
    state.students = data.students || [];

    const statusBadge = {
      active: ['Faol', 'badge-green'],
      lead: ['Ariza', 'badge-amber'],
      paused: ['Pauza', 'badge-slate'],
      graduated: ['Bitirgan', 'badge-blue'],
    };

    const tbody = document.getElementById('studentsTbody');
    if (!state.students.length) {
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; color:var(--muted); padding:24px;">O‘quvchilar topilmadi</td></tr>';
      return;
    }

    tbody.innerHTML = state.students
      .map((s) => {
        const [lbl, cls] = statusBadge[s.status] || [s.status, 'badge-slate'];
        return `
          <tr>
            <td><strong>${esc(s.first_name)} ${esc(s.last_name)}</strong></td>
            <td>${s.age} yosh</td>
            <td>${esc(s.phone)}</td>
            <td>${esc(s.course_name || '—')}<br><small style="color:var(--muted)">${esc(s.group_name || 'Guruhsiz')}</small></td>
            <td>${esc(s.branch_name || '—')}</td>
            <td><strong>${money(s.total_paid)}</strong><br><small style="color:var(--muted)">${s.payment_count} ta chek</small></td>
            <td><span class="badge ${cls}">${lbl}</span></td>
            <td>
              <div class="row-actions">
                <button class="btn btn-outline btn-sm" data-view="${s.id}">Cheklar</button>
                ${canPay ? `<button class="btn btn-success btn-sm" data-pay="${s.id}">To‘lov</button>` : ''}
                ${canEdit ? `<button class="btn btn-outline btn-sm" data-edit="${s.id}">Tahrir</button>` : ''}
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-view]').forEach((b) =>
      b.addEventListener('click', () => openStudentProfileModal(Number(b.dataset.view)))
    );
    tbody.querySelectorAll('[data-pay]').forEach((b) =>
      b.addEventListener('click', () => {
        state.selectedStudent = state.students.find((x) => x.id === Number(b.dataset.pay));
        state.activeTab = 'cashier';
        renderSidebar();
        renderActiveTab();
      })
    );
    tbody.querySelectorAll('[data-edit]').forEach((b) =>
      b.addEventListener('click', () => openStudentFormModal(state.students.find((x) => x.id === Number(b.dataset.edit)), load))
    );
  };

  document.getElementById('addStudentBtn')?.addEventListener('click', () => openStudentFormModal(null, load));
  document.getElementById('studentSearch').addEventListener('input', load);
  document.getElementById('studentStatusFilter').addEventListener('change', load);
  await load();
}

function openStudentFormModal(student, onSaved) {
  const isEdit = Boolean(student);
  openModal(
    isEdit ? 'O‘quvchini tahrirlash' : 'Yangi o‘quvchini ro‘yxatdan o‘tkazish',
    `
      <form id="studentForm" class="form-grid">
        <div class="field"><label>Ism *</label><input class="input" id="stFirst" required value="${esc(student?.first_name || '')}" /></div>
        <div class="field"><label>Familya *</label><input class="input" id="stLast" required value="${esc(student?.last_name || '')}" /></div>
        <div class="field"><label>Yoshi *</label><input class="input" id="stAge" type="number" min="6" max="100" required value="${esc(student?.age || '')}" /></div>
        <div class="field"><label>Telefon raqami *</label><input class="input" id="stPhone" required value="${esc(student?.phone || '+998 ')}" /></div>
        <div class="field">
          <label>Filial</label>
          <select class="select" id="stBranch">
            ${state.branches.map((b) => `<option value="${b.id}" ${student?.branch_id === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Kurs</label>
          <select class="select" id="stCourse">
            ${state.courses.map((c) => `<option value="${c.id}" ${student?.course_id === c.id ? 'selected' : ''}>${esc(c.name)} (${money(c.monthly_price)})</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Guruh</label>
          <select class="select" id="stGroup">
            <option value="">Guruh tanlanmagan</option>
            ${state.groups.map((g) => `<option value="${g.id}" ${student?.group_id === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Status</label>
          <select class="select" id="stStatus">
            <option value="active" ${student?.status === 'active' ? 'selected' : ''}>Faol</option>
            <option value="lead" ${student?.status === 'lead' ? 'selected' : ''}>Yangi ariza</option>
            <option value="paused" ${student?.status === 'paused' ? 'selected' : ''}>To‘xtatilgan</option>
            <option value="graduated" ${student?.status === 'graduated' ? 'selected' : ''}>Bitirgan</option>
          </select>
        </div>
        <div class="field full"><label>Izoh</label><input class="input" id="stNotes" value="${esc(student?.notes || '')}" /></div>
        <div class="field full">
          <button type="submit" class="btn btn-primary" style="width:100%;">${isEdit ? 'Yangilash' : 'Ro‘yxatdan o‘tkazish'}</button>
        </div>
      </form>
    `
  );

  document.getElementById('studentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      first_name: document.getElementById('stFirst').value.trim(),
      last_name: document.getElementById('stLast').value.trim(),
      age: Number(document.getElementById('stAge').value),
      phone: document.getElementById('stPhone').value.trim(),
      branch_id: Number(document.getElementById('stBranch').value) || null,
      course_id: Number(document.getElementById('stCourse').value) || null,
      group_id: Number(document.getElementById('stGroup').value) || null,
      status: document.getElementById('stStatus').value,
      notes: document.getElementById('stNotes').value.trim(),
    };
    try {
      const res = await api(isEdit ? `/api/students/${student.id}` : '/api/students', {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      toast(res.message);
      closeModal();
      await onSaved();
    } catch (err) {
      toast(err.message, 'err');
    }
  });
}

async function openStudentProfileModal(studentId) {
  const data = await api(`/api/students/${studentId}`);
  const s = data.student;
  const pays = data.payments || [];

  openModal(
    `O‘quvchi: ${s.first_name} ${s.last_name}`,
    `
      <div style="background:#f8fafc; border:1px solid var(--border); border-radius:12px; padding:14px; margin-bottom:16px; display:grid; gap:6px; font-size:0.9rem;">
        <div class="meta-line">${icon('phone', 14)} <strong>${esc(s.phone)}</strong> • ${icon('cake', 14)} ${s.age} yosh</div>
        <div class="meta-line">${icon('map-pin', 14)} Filial: ${esc(s.branch_name || '—')} • ${icon('book-open', 14)} Kurs: ${esc(s.course_name || '—')}</div>
        <div class="meta-line">${icon('users', 14)} Guruh: ${esc(s.group_name || 'Biriktirilmagan')}</div>
      </div>
      <h4 style="margin-bottom:10px;">O‘quvchiga biriktirilgan cheklar (${pays.length})</h4>
      ${
        pays.length
          ? pays
              .map(
                (p) => `
              <div style="border:1px solid var(--border); border-radius:10px; padding:10px 12px; margin-bottom:8px; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
                <div>
                  <strong>${esc(p.receipt_number)}</strong> — <strong>${money(p.amount)}</strong>
                  <span class="badge ${p.method === 'naqt' ? 'badge-green' : 'badge-blue'}">${p.method === 'naqt' ? 'Naqt' : 'Karta'}</span>
                  <div class="meta-line" style="font-size:0.78rem; color:var(--muted);">${icon('clock', 12)} ${esc(p.paid_at)} • Kassir: ${esc(p.cashier_name || '—')}</div>
                </div>
                <div style="display:flex; gap:6px;">
                  ${p.receipt_file_url ? `<a href="${esc(p.receipt_file_url)}" target="_blank" class="btn btn-outline btn-sm">${icon('paperclip', 13)} Fayl</a>` : ''}
                  ${['superadmin', 'registrator', 'kassir'].includes(state.user.role) ? `<button class="btn btn-primary btn-sm" data-open-chk="${p.id}">${icon('receipt', 13)} Chek</button>` : ''}
                </div>
              </div>
            `
              )
              .join('')
          : '<div style="color:var(--muted); padding:12px;">Hozircha to‘lov cheklari yo‘q.</div>'
      }
    `
  );

  document.querySelectorAll('[data-open-chk]').forEach((b) =>
    b.addEventListener('click', () => openReceiptModal(Number(b.dataset.openChk)))
  );
}

// ===== 5. KURSLAR VA NARXLAR (Registrator + SuperAdmin) =====
async function renderCourses(main) {
  setHeader(
    'Kurslar va Narxlar',
    'Registrator va SuperAdmin kurs narxlarini real vaqtda boshqaradi',
    `<button class="btn btn-primary btn-sm" id="addCourseBtn">+ Yangi kurs</button>`
  );

  const data = await api('/api/courses');
  state.courses = data.courses || [];

  main.innerHTML = `
    <div class="panel">
      <div class="table-wrap">
        <table>
          <thead><tr><th>Kurs nomi</th><th>Oylik narx</th><th>Davomiyligi</th><th>Daraja</th><th>O‘quvchi</th><th>Amallar</th></tr></thead>
          <tbody>
            ${state.courses
              .map(
                (c) => `
                <tr>
                  <td><strong>${esc(c.name)}</strong><br><small style="color:var(--muted)">${esc(c.description)}</small></td>
                  <td><strong style="color:var(--primary);">${money(c.monthly_price)}</strong></td>
                  <td>${c.duration_months} oy</td>
                  <td><span class="badge badge-slate">${esc(c.level)}</span></td>
                  <td>${c.student_count}</td>
                  <td>
                    <div class="row-actions">
                      <button class="btn btn-outline btn-sm" data-edit="${c.id}">Narx / Tahrir</button>
                    </div>
                  </td>
                </tr>
              `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  const openCourseModal = (course = null) => {
    const isEdit = Boolean(course);
    openModal(
      isEdit ? 'Kurs va narxni tahrirlash' : 'Yangi kurs qo‘shish',
      `
        <form id="courseForm" class="form-grid">
          <div class="field full"><label>Kurs nomi *</label><input class="input" id="cName" required value="${esc(course?.name || '')}" /></div>
          <div class="field"><label>Oylik narxi (so‘m) *</label><input class="input" id="cPrice" type="number" min="0" required value="${esc(course?.monthly_price ?? 1200000)}" /></div>
          <div class="field"><label>Davomiyligi (oy)</label><input class="input" id="cDur" type="number" min="1" max="36" value="${esc(course?.duration_months ?? 6)}" /></div>
          <div class="field full"><label>Daraja</label><input class="input" id="cLevel" value="${esc(course?.level || 'Boshlang‘ich')}" /></div>
          <div class="field full"><label>Tavsif</label><textarea class="textarea" id="cDesc" rows="2">${esc(course?.description || '')}</textarea></div>
          <div class="field full"><button type="submit" class="btn btn-primary" style="width:100%;">${isEdit ? 'Saqlash' : 'Qo‘shish'}</button></div>
        </form>
      `
    );
    document.getElementById('courseForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api(isEdit ? `/api/courses/${course.id}` : '/api/courses', {
          method: isEdit ? 'PUT' : 'POST',
          body: JSON.stringify({
            name: document.getElementById('cName').value.trim(),
            monthly_price: Number(document.getElementById('cPrice').value),
            duration_months: Number(document.getElementById('cDur').value),
            level: document.getElementById('cLevel').value.trim(),
            description: document.getElementById('cDesc').value.trim(),
          }),
        });
        toast(res.message);
        closeModal();
        await renderCourses(main);
      } catch (err) {
        toast(err.message, 'err');
      }
    });
  };

  document.getElementById('addCourseBtn').addEventListener('click', () => openCourseModal(null));
  main.querySelectorAll('[data-edit]').forEach((b) =>
    b.addEventListener('click', () => openCourseModal(state.courses.find((x) => x.id === Number(b.dataset.edit))))
  );
}

// ===== 6. GURUHLAR (Admin + SuperAdmin) =====
async function renderGroups(main) {
  setHeader(
    'Guruhlar boshqaruvi',
    'Yangi guruh oching, teacher/support biriktiring va o‘quvchilar sonini kuzating',
    `<button class="btn btn-primary btn-sm" id="addGroupBtn">+ Yangi guruh ochish</button>`
  );

  const [gData, tData] = await Promise.all([api('/api/groups'), api('/api/team')]);
  state.groups = gData.groups || [];
  state.team = tData.items || [];

  const teachers = state.team.filter((x) => x.type === 'teacher');
  const supports = state.team.filter((x) => x.type === 'support_teacher');

  main.innerHTML = `
    <div class="panel">
      <div class="table-wrap">
        <table>
          <thead><tr><th>Guruh</th><th>Kurs / Filial</th><th>Teacher / Support</th><th>Jadval &amp; Xona</th><th>O‘quvchilar</th><th>Status</th><th>Amal</th></tr></thead>
          <tbody>
            ${state.groups
              .map(
                (g) => `
                <tr>
                  <td><strong>${esc(g.name)}</strong></td>
                  <td>${esc(g.course_name)}<br><small style="color:var(--muted)">${esc(g.branch_name)}</small></td>
                  <td>${esc(g.teacher_name || '—')}<br><small style="color:var(--muted)">Support: ${esc(g.support_teacher_name || '—')}</small></td>
                  <td>${esc(g.schedule || '—')}<br><small style="color:var(--muted)">${esc(g.room || '')}</small></td>
                  <td><strong>${g.student_count}</strong> / ${g.max_students}</td>
                  <td><span class="badge ${g.status === 'active' ? 'badge-green' : g.status === 'planned' ? 'badge-amber' : 'badge-slate'}">${esc(g.status)}</span></td>
                  <td>
                    <div class="row-actions">
                      <button class="btn btn-outline btn-sm" data-edit="${g.id}">Tahrir</button>
                      <button class="btn btn-danger btn-sm" data-del="${g.id}">O‘chir</button>
                    </div>
                  </td>
                </tr>
              `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  const openGroupModal = (g = null) => {
    const isEdit = Boolean(g);
    openModal(
      isEdit ? 'Guruhni tahrirlash' : 'Yangi guruh ochish',
      `
        <form id="groupForm" class="form-grid">
          <div class="field full"><label>Guruh nomi *</label><input class="input" id="gName" required value="${esc(g?.name || '')}" placeholder="Masalan: BE-105 Node.js" /></div>
          <div class="field">
            <label>Kurs *</label>
            <select class="select" id="gCourse">${state.courses.map((c) => `<option value="${c.id}" ${g?.course_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
          </div>
          <div class="field">
            <label>Filial *</label>
            <select class="select" id="gBranch">${state.branches.map((b) => `<option value="${b.id}" ${g?.branch_id === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>
          </div>
          <div class="field">
            <label>Teacher</label>
            <select class="select" id="gTeacher">
              <option value="">Tayinlanmagan</option>
              ${teachers.map((t) => `<option value="${t.id}" ${g?.teacher_id === t.id ? 'selected' : ''}>${esc(t.full_name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>Support Teacher</label>
            <select class="select" id="gSupport">
              <option value="">Tayinlanmagan</option>
              ${supports.map((t) => `<option value="${t.id}" ${g?.support_teacher_id === t.id ? 'selected' : ''}>${esc(t.full_name)}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>Jadval</label><input class="input" id="gSchedule" value="${esc(g?.schedule || 'Du-Cho-Ju 18:30')}" /></div>
          <div class="field"><label>Xona</label><input class="input" id="gRoom" value="${esc(g?.room || '201-xona')}" /></div>
          <div class="field"><label>Max o‘quvchi</label><input class="input" id="gMax" type="number" min="1" max="100" value="${esc(g?.max_students || 18)}" /></div>
          <div class="field">
            <label>Status</label>
            <select class="select" id="gStatus">
              <option value="active" ${g?.status === 'active' ? 'selected' : ''}>Faol</option>
              <option value="planned" ${g?.status === 'planned' ? 'selected' : ''}>Rejalashtirilgan</option>
              <option value="completed" ${g?.status === 'completed' ? 'selected' : ''}>Yakunlangan</option>
            </select>
          </div>
          <div class="field full"><button type="submit" class="btn btn-primary" style="width:100%;">${isEdit ? 'Saqlash' : 'Guruh ochish'}</button></div>
        </form>
      `
    );
    document.getElementById('groupForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api(isEdit ? `/api/groups/${g.id}` : '/api/groups', {
          method: isEdit ? 'PUT' : 'POST',
          body: JSON.stringify({
            name: document.getElementById('gName').value.trim(),
            course_id: Number(document.getElementById('gCourse').value),
            branch_id: Number(document.getElementById('gBranch').value),
            teacher_id: Number(document.getElementById('gTeacher').value) || null,
            support_teacher_id: Number(document.getElementById('gSupport').value) || null,
            schedule: document.getElementById('gSchedule').value.trim(),
            room: document.getElementById('gRoom').value.trim(),
            max_students: Number(document.getElementById('gMax').value),
            status: document.getElementById('gStatus').value,
          }),
        });
        toast(res.message);
        closeModal();
        await renderGroups(main);
      } catch (err) {
        toast(err.message, 'err');
      }
    });
  };

  document.getElementById('addGroupBtn').addEventListener('click', () => openGroupModal(null));
  main.querySelectorAll('[data-edit]').forEach((b) =>
    b.addEventListener('click', () => openGroupModal(state.groups.find((x) => x.id === Number(b.dataset.edit))))
  );
  main.querySelectorAll('[data-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('Haqiqatan ham bu guruhni o‘chirasizmi?')) return;
      try {
        const res = await api(`/api/groups/${b.dataset.del}`, { method: 'DELETE' });
        toast(res.message);
        await renderGroups(main);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );
}

// ===== 7. SAYT KARTALARI & RASMLAR (Menejer: faqat o'z filiali!) =====
async function renderCardsTab(main) {
  const isMenejer = state.user.role === 'menejer';
  setHeader(
    'Sayt bo‘limlari va kartochkalar',
    isMenejer
      ? `Siz Menejer sifatida FAQAT "${state.user.branch_name}" filialining kartalarini yuklay olasiz`
      : 'Asosiy sayt bo‘limlari va barcha filiallarga rasm/kartochka yuklang',
    `<button class="btn btn-primary btn-sm" id="addCardBtn">+ Yangi karta / rasm</button>`
  );

  const data = await api('/api/cards');
  const cards = data.cards || [];

  main.innerHTML = `
    <div class="panel">
      <div class="table-wrap">
        <table>
          <thead><tr><th>Rasm</th><th>Sarlavha</th><th>Bo‘lim</th><th>Filial</th><th>Yuklagan</th><th>Amal</th></tr></thead>
          <tbody>
            ${
              cards.length
                ? cards
                    .map(
                      (c) => `
                  <tr>
                    <td><img class="thumb" src="${esc(c.image_url || '/assets/real-backend.jpg')}" alt="" /></td>
                    <td><strong>${esc(c.title)}</strong><br><small style="color:var(--muted)">${esc(c.subtitle.slice(0, 70))}</small></td>
                    <td><span class="badge badge-blue">${esc(SECTION_LABELS[c.section] || c.section)}</span></td>
                    <td>${c.branch_name ? `<span class="badge badge-green">${esc(c.branch_name)}</span>` : '<span class="badge badge-slate">Umumiy sayt</span>'}</td>
                    <td>${esc(c.creator_name || '—')}<br><small style="color:var(--muted)">${esc(c.creator_role || '')}</small></td>
                    <td>
                      <div class="row-actions">
                        <button class="btn btn-outline btn-sm" data-edit="${c.id}">Tahrir</button>
                        <button class="btn btn-danger btn-sm" data-del="${c.id}">O‘chir</button>
                      </div>
                    </td>
                  </tr>
                `
                    )
                    .join('')
                : '<tr><td colspan="6" style="text-align:center; color:var(--muted); padding:24px;">Kartalar mavjud emas</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  const openCardModal = (c = null) => {
    const isEdit = Boolean(c);
    openModal(
      isEdit ? 'Kartani tahrirlash' : 'Saytga yangi karta va rasm yuklash',
      `
        <form id="cardForm" class="form-grid">
          <div class="field full"><label>Sarlavha *</label><input class="input" id="cdTitle" required value="${esc(c?.title || '')}" /></div>
          <div class="field">
            <label>Sayt bo‘limi</label>
            <select class="select" id="cdSection">
              ${Object.entries(SECTION_LABELS).map(([k, v]) => `<option value="${k}" ${(c?.section || (isMenejer ? 'branch_highlight' : 'features')) === k ? 'selected' : ''}>${v}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>Filial</label>
            ${
              isMenejer
                ? `<input class="input" disabled value="${esc(state.user.branch_name)} (qat‘iy)" />`
                : `<select class="select" id="cdBranch">
                     <option value="">Umumiy sayt (barcha filiallar)</option>
                     ${state.branches.map((b) => `<option value="${b.id}" ${c?.branch_id === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
                   </select>`
            }
          </div>
          <div class="field"><label>Nishon (Badge)</label><input class="input" id="cdBadge" value="${esc(c?.badge || '')}" placeholder="Masalan: Yangilik" /></div>
          <div class="field"><label>Tartib raqami</label><input class="input" id="cdOrder" type="number" value="${esc(c?.sort_order ?? 1)}" /></div>
          <div class="field full">
            <label>Rasm fayli yuklash (JPG/PNG/WEBP)</label>
            <input class="input" id="cdFile" type="file" accept="image/*" />
          </div>
          <div class="field full">
            <label>Yoki rasm URL manzili</label>
            <input class="input" id="cdUrl" value="${esc(c?.image_url || '/assets/real-branch.jpg')}" />
          </div>
          <div class="field full"><label>Tavsif</label><textarea class="textarea" id="cdSub" rows="2">${esc(c?.subtitle || '')}</textarea></div>
          <div class="field full"><button type="submit" class="btn btn-primary" style="width:100%;">${isEdit ? 'Saqlash' : 'Yuklash'}</button></div>
        </form>
      `
    );
    document.getElementById('cardForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        let image_url = document.getElementById('cdUrl').value.trim();
        const fileEl = document.getElementById('cdFile');
        if (fileEl.files && fileEl.files[0]) {
          image_url = await uploadFile(fileEl.files[0]);
        }
        const payload = {
          title: document.getElementById('cdTitle').value.trim(),
          section: document.getElementById('cdSection').value,
          badge: document.getElementById('cdBadge').value.trim(),
          sort_order: Number(document.getElementById('cdOrder').value) || 0,
          subtitle: document.getElementById('cdSub').value.trim(),
          image_url,
          branch_id: isMenejer ? state.user.branch_id : Number(document.getElementById('cdBranch').value) || null,
        };
        const res = await api(isEdit ? `/api/cards/${c.id}` : '/api/cards', {
          method: isEdit ? 'PUT' : 'POST',
          body: JSON.stringify(payload),
        });
        toast(res.message);
        closeModal();
        await renderCardsTab(main);
      } catch (err) {
        toast(err.message, 'err');
      }
    });
  };

  document.getElementById('addCardBtn').addEventListener('click', () => openCardModal(null));
  main.querySelectorAll('[data-edit]').forEach((b) =>
    b.addEventListener('click', () => openCardModal(cards.find((x) => x.id === Number(b.dataset.edit))))
  );
  main.querySelectorAll('[data-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('Kartani o‘chirasizmi?')) return;
      try {
        const res = await api(`/api/cards/${b.dataset.del}`, { method: 'DELETE' });
        toast(res.message);
        await renderCardsTab(main);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );
}

// ===== 8. TEACHER / SUPPORT TEACHER / INTERVIEW =====
async function renderTeamTab(main) {
  setHeader(
    'Teacher, Support Teacher va Intervyular',
    'Admin yuklagan barcha yozuvlar SuperAdmin panelida ham to‘liq ko‘rinib turadi',
    `<button class="btn btn-primary btn-sm" id="addTeamBtn">+ Yangi yuklash</button>`
  );

  const data = await api('/api/team');
  state.team = data.items || [];

  main.innerHTML = `
    <div class="panel">
      <div class="panel-head">
        <div class="filter-pills" id="teamFilterPills">
          <button class="pill ${state.teamFilter === 'all' ? 'active' : ''}" data-t="all">Barchasi (${state.team.length})</button>
          <button class="pill ${state.teamFilter === 'teacher' ? 'active' : ''}" data-t="teacher">Teachers (${state.team.filter((x) => x.type === 'teacher').length})</button>
          <button class="pill ${state.teamFilter === 'support_teacher' ? 'active' : ''}" data-t="support_teacher">Support Teachers (${state.team.filter((x) => x.type === 'support_teacher').length})</button>
          <button class="pill ${state.teamFilter === 'interview' ? 'active' : ''}" data-t="interview">Intervyular (${state.team.filter((x) => x.type === 'interview').length})</button>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Rasm</th><th>Turi</th><th>Ism / Sarlavha</th><th>Filial</th><th>Yuklagan (Admin)</th><th>Amal</th></tr></thead>
          <tbody id="teamTbody"></tbody>
        </table>
      </div>
    </div>
  `;

  const draw = () => {
    const filtered = state.team.filter((x) => state.teamFilter === 'all' || x.type === state.teamFilter);
    const badgeMap = { teacher: 'badge-blue', support_teacher: 'badge-green', interview: 'badge-red' };
    const tbody = document.getElementById('teamTbody');
    tbody.innerHTML = filtered
      .map(
        (x) => `
        <tr>
          <td><img class="thumb" src="${esc(x.photo_url || '/assets/real-backend.jpg')}" alt="" /></td>
          <td><span class="badge ${badgeMap[x.type]}">${esc(TEAM_LABELS[x.type])}</span></td>
          <td><strong>${esc(x.full_name)}</strong><br><small style="color:var(--muted)">${esc(x.role_title)}</small></td>
          <td>${esc(x.branch_name || 'Umumiy')}</td>
          <td><strong>${esc(x.creator_name || '—')}</strong><br><small style="color:var(--muted)">${esc(x.creator_role || '')}</small></td>
          <td>
            <div class="row-actions">
              <button class="btn btn-outline btn-sm" data-edit="${x.id}">Tahrir</button>
              <button class="btn btn-danger btn-sm" data-del="${x.id}">O‘chir</button>
            </div>
          </td>
        </tr>
      `
      )
      .join('');

    tbody.querySelectorAll('[data-edit]').forEach((b) =>
      b.addEventListener('click', () => openTeamModal(state.team.find((x) => x.id === Number(b.dataset.edit))))
    );
    tbody.querySelectorAll('[data-del]').forEach((b) =>
      b.addEventListener('click', async () => {
        if (!confirm('O‘chirishni tasdiqlaysizmi?')) return;
        try {
          const res = await api(`/api/team/${b.dataset.del}`, { method: 'DELETE' });
          toast(res.message);
          await renderTeamTab(main);
        } catch (err) {
          toast(err.message, 'err');
        }
      })
    );
  };

  const openTeamModal = (item = null) => {
    const isEdit = Boolean(item);
    openModal(
      isEdit ? 'Yozuvni tahrirlash' : 'Teacher / Support / Interview yuklash',
      `
        <form id="teamForm" class="form-grid">
          <div class="field">
            <label>Turi *</label>
            <select class="select" id="tmType" ${isEdit ? 'disabled' : ''}>
              <option value="teacher" ${item?.type === 'teacher' ? 'selected' : ''}>Teacher</option>
              <option value="support_teacher" ${item?.type === 'support_teacher' ? 'selected' : ''}>Support Teacher</option>
              <option value="interview" ${item?.type === 'interview' ? 'selected' : ''}>Interview</option>
            </select>
          </div>
          <div class="field">
            <label>Filial</label>
            <select class="select" id="tmBranch">
              <option value="">Umumiy</option>
              ${state.branches.map((b) => `<option value="${b.id}" ${item?.branch_id === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field full"><label>Ism-familya yoki Interview sarlavhasi *</label><input class="input" id="tmName" required value="${esc(item?.full_name || '')}" /></div>
          <div class="field full"><label>Lavozim / Yo‘nalish</label><input class="input" id="tmRole" value="${esc(item?.role_title || '')}" placeholder="Masalan: Senior Node.js Mentor" /></div>
          <div class="field full"><label>Video havola (Interview uchun ixtiyoriy)</label><input class="input" id="tmVideo" value="${esc(item?.video_url || '')}" placeholder="https://youtube.com/..." /></div>
          <div class="field full"><label>Rasm fayli yuklash</label><input class="input" id="tmFile" type="file" accept="image/*" /></div>
          <div class="field full"><label>Yoki rasm URL</label><input class="input" id="tmPhoto" value="${esc(item?.photo_url || '/assets/real-backend.jpg')}" /></div>
          <div class="field full"><label>Qisqacha ma‘lumot (Bio)</label><textarea class="textarea" id="tmBio" rows="2">${esc(item?.bio || '')}</textarea></div>
          <div class="field full"><button type="submit" class="btn btn-primary" style="width:100%;">${isEdit ? 'Saqlash' : 'Yuklash'}</button></div>
        </form>
      `
    );
    document.getElementById('teamForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        let photo_url = document.getElementById('tmPhoto').value.trim();
        const fileEl = document.getElementById('tmFile');
        if (fileEl.files && fileEl.files[0]) photo_url = await uploadFile(fileEl.files[0]);

        const res = await api(isEdit ? `/api/team/${item.id}` : '/api/team', {
          method: isEdit ? 'PUT' : 'POST',
          body: JSON.stringify({
            type: isEdit ? item.type : document.getElementById('tmType').value,
            branch_id: Number(document.getElementById('tmBranch').value) || null,
            full_name: document.getElementById('tmName').value.trim(),
            role_title: document.getElementById('tmRole').value.trim(),
            video_url: document.getElementById('tmVideo').value.trim(),
            photo_url,
            bio: document.getElementById('tmBio').value.trim(),
          }),
        });
        toast(res.message);
        closeModal();
        await renderTeamTab(main);
      } catch (err) {
        toast(err.message, 'err');
      }
    });
  };

  document.getElementById('teamFilterPills').querySelectorAll('.pill').forEach((p) => {
    p.addEventListener('click', () => {
      state.teamFilter = p.dataset.t;
      document.getElementById('teamFilterPills').querySelectorAll('.pill').forEach((x) => x.classList.remove('active'));
      p.classList.add('active');
      draw();
    });
  });
  document.getElementById('addTeamBtn').addEventListener('click', () => openTeamModal(null));
  draw();
}

// ===== 9. SUPERADMIN: XODIMLAR & FILIALLAR =====
async function renderUsersTab(main) {
  setHeader(
    'Xodimlar va Filiallar (SuperAdmin)',
    'Yangi Admin, Registrator, Kassir, Menejer qo‘shish va filiallarni boshqarish',
    `<div style="display:flex; gap:8px;">
      <button class="btn btn-outline btn-sm" id="addBranchBtn">+ Yangi filial</button>
      <button class="btn btn-primary btn-sm" id="addUserBtn">+ Yangi xodim</button>
    </div>`
  );

  const [uData, bData] = await Promise.all([api('/api/users'), api('/api/branches')]);
  const users = uData.users || [];
  state.branches = bData.branches || [];

  main.innerHTML = `
    <div class="panel">
      <div class="panel-head"><h3>Xodimlar (${users.length})</h3></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>F.I.Sh.</th><th>Login</th><th>Telefon</th><th>Rol</th><th>Filial</th><th>Holat</th><th>Amal</th></tr></thead>
          <tbody>
            ${users
              .map(
                (u) => `
                <tr>
                  <td><strong>${esc(u.full_name)}</strong></td>
                  <td><code>@${esc(u.username)}</code></td>
                  <td>${esc(u.phone || '—')}</td>
                  <td><span class="badge ${ROLE_BADGE[u.role]}">${esc(u.role_label)}</span></td>
                  <td>${esc(u.branch_name || 'Barcha filiallar')}</td>
                  <td><span class="badge ${u.is_active ? 'badge-green' : 'badge-red'}">${u.is_active ? 'Faol' : 'Bloklangan'}</span></td>
                  <td>
                    <div class="row-actions">
                      <button class="btn btn-outline btn-sm" data-edit="${u.id}">Tahrir</button>
                      ${u.id !== state.user.id ? `<button class="btn btn-danger btn-sm" data-del="${u.id}">O‘chir</button>` : ''}
                    </div>
                  </td>
                </tr>
              `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head"><h3>Filiallar (${state.branches.length})</h3></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Nomi</th><th>Manzil</th><th>Telefon</th><th>Xodim / Guruh / O‘quvchi</th><th>Amal</th></tr></thead>
          <tbody>
            ${state.branches
              .map(
                (b) => `
                <tr>
                  <td><strong>${esc(b.name)}</strong></td>
                  <td>${esc(b.address)}</td>
                  <td>${esc(b.phone)}</td>
                  <td>${b.staff_count} / ${b.group_count} / ${b.student_count}</td>
                  <td><button class="btn btn-danger btn-sm" data-del-b="${b.id}">O‘chir</button></td>
                </tr>
              `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  const openUserModal = (user = null) => {
    const isEdit = Boolean(user);
    openModal(
      isEdit ? 'Xodimni tahrirlash' : 'Yangi xodim qo‘shish',
      `
        <form id="userForm" class="form-grid">
          <div class="field full"><label>F.I.Sh. *</label><input class="input" id="uFull" required value="${esc(user?.full_name || '')}" /></div>
          <div class="field"><label>Login *</label><input class="input" id="uName" required ${isEdit ? 'disabled' : ''} value="${esc(user?.username || '')}" /></div>
          <div class="field"><label>Telefon</label><input class="input" id="uPhone" value="${esc(user?.phone || '+998 ')}" /></div>
          <div class="field">
            <label>Rol *</label>
            <select class="select" id="uRole">
              <option value="admin" ${user?.role === 'admin' ? 'selected' : ''}>Admin</option>
              <option value="menejer" ${user?.role === 'menejer' ? 'selected' : ''}>Menejer (filial bo‘yicha)</option>
              <option value="registrator" ${user?.role === 'registrator' ? 'selected' : ''}>Registrator</option>
              <option value="kassir" ${user?.role === 'kassir' ? 'selected' : ''}>Kassir</option>
              <option value="superadmin" ${user?.role === 'superadmin' ? 'selected' : ''}>SuperAdmin</option>
            </select>
          </div>
          <div class="field">
            <label>Filial (Menejer uchun majburiy)</label>
            <select class="select" id="uBranch">
              <option value="">— Tanlanmagan —</option>
              ${state.branches.map((b) => `<option value="${b.id}" ${user?.branch_id === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field full"><label>${isEdit ? 'Yangi parol (o‘zgartirish uchun)' : 'Parol (kamida 6 belgi) *'}</label><input class="input" id="uPass" type="password" ${isEdit ? '' : 'required minlength="6"'} /></div>
          ${
            isEdit
              ? `<div class="field full"><label style="display:flex;align-items:center;gap:8px;"><input type="checkbox" id="uActive" ${user.is_active ? 'checked' : ''} /> Akkaunt faol</label></div>`
              : ''
          }
          <div class="field full"><button type="submit" class="btn btn-primary" style="width:100%;">${isEdit ? 'Saqlash' : 'Qo‘shish'}</button></div>
        </form>
      `
    );
    document.getElementById('userForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api(isEdit ? `/api/users/${user.id}` : '/api/users', {
          method: isEdit ? 'PUT' : 'POST',
          body: JSON.stringify({
            full_name: document.getElementById('uFull').value.trim(),
            username: document.getElementById('uName').value.trim(),
            phone: document.getElementById('uPhone').value.trim(),
            role: document.getElementById('uRole').value,
            branch_id: Number(document.getElementById('uBranch').value) || null,
            password: document.getElementById('uPass').value || undefined,
            is_active: isEdit ? document.getElementById('uActive').checked : true,
          }),
        });
        toast(res.message);
        closeModal();
        await renderUsersTab(main);
      } catch (err) {
        toast(err.message, 'err');
      }
    });
  };

  document.getElementById('addUserBtn').addEventListener('click', () => openUserModal(null));
  main.querySelectorAll('[data-edit]').forEach((b) =>
    b.addEventListener('click', () => openUserModal(users.find((x) => x.id === Number(b.dataset.edit))))
  );
  main.querySelectorAll('[data-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('Xodimni o‘chirasizmi?')) return;
      try {
        const res = await api(`/api/users/${b.dataset.del}`, { method: 'DELETE' });
        toast(res.message);
        await renderUsersTab(main);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );

  document.getElementById('addBranchBtn').addEventListener('click', () => {
    openModal(
      'Yangi filial qo‘shish',
      `
        <form id="branchForm" class="form-grid">
          <div class="field full"><label>Filial nomi *</label><input class="input" id="bName" required placeholder="Masalan: Olmazor filiali" /></div>
          <div class="field full"><label>Manzil</label><input class="input" id="bAddr" /></div>
          <div class="field full"><label>Telefon</label><input class="input" id="bPhone" value="+998 71 " /></div>
          <div class="field full"><button type="submit" class="btn btn-primary" style="width:100%;">Qo‘shish</button></div>
        </form>
      `
    );
    document.getElementById('branchForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api('/api/branches', {
          method: 'POST',
          body: JSON.stringify({
            name: document.getElementById('bName').value.trim(),
            address: document.getElementById('bAddr').value.trim(),
            phone: document.getElementById('bPhone').value.trim(),
          }),
        });
        toast(res.message);
        closeModal();
        await renderUsersTab(main);
      } catch (err) {
        toast(err.message, 'err');
      }
    });
  });

  main.querySelectorAll('[data-del-b]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('Filialni o‘chirasizmi?')) return;
      try {
        const res = await api(`/api/branches/${b.dataset.delB}`, { method: 'DELETE' });
        toast(res.message);
        await renderUsersTab(main);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );
}

// ===== 10. SAQLANGAN LOGINLAR (SESSIONLAR) =====
async function renderSessionsTab(main) {
  setHeader(
    'Saqlangan Loginlar (SQLite Sessions)',
    'Login qanday qilib xavfsiz cookie va ma‘lumotlar bazasida saqlanishini amalda ko‘ring'
  );
  const data = await api('/api/auth/sessions');
  const sessions = data.sessions || [];

  main.innerHTML = `
    <div class="panel">
      <h3 style="margin-bottom:10px;">Qanday ishlaydi?</h3>
      <div style="font-size:0.9rem; color:#334155; display:grid; gap:6px;">
        <div>1. Login qilganingizda parol <code>scrypt + salt</code> orqali tekshiriladi.</div>
        <div>2. Server 32 baytlik tasodifiy token yaratib, uning <code>SHA-256</code> xeshini SQLite <code>sessions</code> jadvaliga yozadi.</div>
        <div>3. Brauzerga <code>HttpOnly; SameSite=Lax</code> cookie yuboriladi — shuning uchun JavaScript (XSS) tokenni o‘g‘irlay olmaydi.</div>
        <div>4. Har safar sahifa yangilanganda <code>GET /api/auth/me</code> avtomatik chaqirilib, login saqlanib turganini tasdiqlaydi!</div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head"><h3>Faol sessionlar (${sessions.length})</h3></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Token xeshi (qisqa)</th><th>Foydalanuvchi</th><th>Rol</th><th>Yaratilgan</th><th>Tugash vaqti</th></tr></thead>
          <tbody>
            ${sessions
              .map(
                (s) => `
                <tr>
                  <td><code>${esc(s.token_preview)}</code></td>
                  <td><strong>${esc(s.full_name)}</strong> (@${esc(s.username)})</td>
                  <td><span class="badge ${ROLE_BADGE[s.role] || 'badge-slate'}">${esc(s.role)}</span></td>
                  <td>${esc(new Date(s.created_at).toLocaleString('uz-UZ'))}</td>
                  <td>${esc(new Date(s.expires_at).toLocaleString('uz-UZ'))}</td>
                </tr>
              `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

// ===== STARTUP: Login saqlanganligini tekshirish =====
if (typeof hydrateIcons === 'function') hydrateIcons();
(async function init() {
  try {
    const res = await api('/api/auth/me');
    if (res.ok && res.user) {
      state.user = res.user;
      state.activeTab = state.user.role === 'kassir' ? 'cashier' : 'dashboard';
      await enterApp();
    }
  } catch {
    document.getElementById('loginView').classList.remove('hidden');
  }
})();
