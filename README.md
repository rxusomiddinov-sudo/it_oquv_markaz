# NextCode IT Academy — Sayt, Admin Panel, Login Saqlash va Payment Tizimi

Ushbu loyiha **Node.js (v24 built-in `node:sqlite` + `node:http` + `node:crypto`)** va zamonaviy frontend asosida qurilgan — **hech qanday tashqi npm paket kerak emas**, darhol ishga tushadi!

## Ishga tushirish

```powershell
cd C:\Users\user\Desktop\payment
npm start
```

Brauzerda oching:
- **Asosiy sayt:** http://localhost:3000
- **Admin Panel / Kassa:** http://localhost:3000/admin

## Demo akkauntlar

| Rol | Login | Parol | Asosiy huquqlar |
| --- | --- | --- | --- |
| **SuperAdmin** | `superadmin` | `Super123!` | Hammasi + xodimlar (admin, registrator, kassir, menejer) va filiallar qo‘shish |
| **Admin** | `admin` | `Admin123!` | Sayt bo‘limlariga rasm/karta yuklash, guruhlar ochish va boshqarish, teacher/support/interview yuklash |
| **Menejer** | `menejer` | `Menejer123!` | Admindan pastda — **faqat o‘z filiali (Chilonzor)** bo‘limlariga rasm/kartochka yuklash |
| **Registrator** | `registrator` | `Reg123!` | Yangi o‘quvchini ro‘yxatdan o‘tkazish, kurs narxlarini boshqarish, to‘lov tizimiga kirish |
| **Kassir** | `kassir` | `Kassir123!` | O‘quvchini topish, to‘lovni tasdiqlash (`naqt`/`karta`), aniq vaqt bilan yozish, chek yaratish va biriktirish |

*(Yana bir menejer: `menejer_y` / `Menejer123!` — Yunusobod filiali chegarasini tekshirish uchun.)*

## Loyihada nimani o‘rganasiz?

1. **Login saqlash (`src/auth.js`)**:
   - Parollar `crypto.scryptSync` + tasodifiy `salt` bilan xeshlanadi (bazada ochiq parol yo‘q!).
   - Session token `SHA-256` bilan xeshlanib SQLite `sessions` jadvaliga saqlanadi.
   - Brauzerga `HttpOnly; SameSite=Lax` cookie yuboriladi — sahifa yangilanganda va server qayta ishga tushganda ham login saqlanadi!
   - `Eslab qolish` belgilansa 30 kun, bo‘lmasa 1 kun amal qiladi.

2. **RBAC — Rollar bo‘yicha ruxsatlar (`src/routes/*.js`)**:
   - Faqat frontend tugmalarini yashirish emas, **backend API** da ham qat'iy tekshiriladi (`403 Forbidden`).
   - Menejer boshqa filial kartasiga tegishga urinsa server rad etadi.
   - Admin yuklagan **Teacher, Support Teacher va Interview** yozuvlari `created_by` bilan saqlanadi va **SuperAdmin** panelida to‘liq ko‘rinadi.

3. **To‘lov tizimi va Chek (`src/routes/payments.js`)**:
   - Har bir to‘lov noyob chek raqami (`CHK-2026-0001`), o‘quvchi, summa, usul (`naqt` / `karta`), aniq sana va soat (`paid_at`), kassir ID bilan saqlanadi.
   - Chekni chop etish (`Print`) va o‘quvchiga chek faylini (rasm/PDF) biriktirish mumkin.
   - O‘quvchining barcha cheklari uning profilida jamlanib turadi.

## Papka tuzilmasi

- `server.js` — HTTP server va routing
- `src/db.js` — SQLite schema (`data/academy.db`) va demo ma'lumotlar
- `src/auth.js` — parol xeshlash, cookie va session saqlash
- `src/uploads.js` — xavfsiz rasm/PDF yuklash (lokalda `data/uploads/`, Vercel/Supabase da Storage)
- `src/supabase.js` — Supabase REST & Storage klienti
- `supabase/schema.sql` — Supabase PostgreSQL jadvallar va Storage bucket
- `scripts/seed-supabase.js` — Supabase demo ma'lumotlarni yuklash
- `api/index.js` — Vercel Serverless Function kirish nuqtasi
- `vercel.json` — Vercel routing va header sozlamalari
- `src/routes/` — barcha API endpointlar (`public`, `auth`, `users`, `content`, `academy`, `payments`)
- `public/` — asosiy sayt (`index.html`, `site.js`), admin panel (`admin.html`, `admin.js`), Lucide ikonkalar (`icons.js`) va real rasmlar (`assets/real-*.jpg`)

## Supabase + GitHub + Vercel Deploy

1. **Supabase loyiha oching**, **SQL Editor** ga [supabase/schema.sql](supabase/schema.sql) faylini nusxalab **Run** bosing.
2. **Supabase API kalitlarini** oling: `Project Settings -> API`:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `SUPABASE_ANON_KEY` (ixtiyoriy)
   - `SUPABASE_STORAGE_BUCKET=uploads`
3. **Demo ma'lumotlarni Supabase ga yuklang**:
   ```powershell
   $env:SUPABASE_URL="https://xxx.supabase.co"
   $env:SUPABASE_SERVICE_ROLE_KEY="eyJ..."
   npm run seed:supabase
   ```
4. **GitHub ga push qiling** (`.env` va `data/` `.gitignore` da himoyalangan!).
5. **Vercel** da repo'ni import qiling, Environment Variables ga `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET=uploads` qo‘shing va **Deploy** bosing.
