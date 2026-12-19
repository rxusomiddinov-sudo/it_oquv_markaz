const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const { loadEnvFile } = require('./src/env');
loadEnvFile();

const { isSupabaseEnabled } = require('./src/supabase');
const { handleSupabaseApiRequest } = require('./src/api-supabase');
const { getDb } = require('./src/db');
const { getSessionUser } = require('./src/auth');
const { sendJson, sendError, readJsonBody } = require('./src/helpers');
const { saveBase64Upload, serveUploadedFile, getMimeByExt } = require('./src/uploads');

const { handlePublicRoutes } = require('./src/routes/public');
const { handleAuthRoutes } = require('./src/routes/auth');
const { handleUsersAndBranchesRoutes } = require('./src/routes/users');
const { handleContentRoutes } = require('./src/routes/content');
const { handleAcademyRoutes } = require('./src/routes/academy');
const { handlePaymentRoutes } = require('./src/routes/payments');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');
const USE_SUPABASE = isSupabaseEnabled();

const db = USE_SUPABASE ? null : getDb();

function serveStatic(res, relPath) {
  const safePath = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);
  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Sahifa topilmadi');
    return;
  }

  const mime = getMimeByExt(fullPath);
  const stream = fs.createReadStream(fullPath);
  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': mime.startsWith('text/html') ? 'no-cache' : 'public, max-age=3600',
  });
  stream.pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname;
    const method = req.method.toUpperCase();

    // 1. Yuklangan fayllar (rasmlar va chek fayllari)
    if (pathname.startsWith('/uploads/') && method === 'GET') {
      serveUploadedFile(res, pathname.slice('/uploads/'.length));
      return;
    }

    // 1.5. Agar .env da Supabase kalitlari bo'lsa, barcha /api/* so'rovlar Supabase ga boradi
    if (USE_SUPABASE && pathname.startsWith('/api/')) {
      await handleSupabaseApiRequest(req, res);
      return;
    }

    // 2. Ommaviy API (lokal SQLite rejimi)
    if (pathname.startsWith('/api/public/')) {
      const handled = await handlePublicRoutes(req, res, db, pathname, method);
      if (handled) return;
    }

    // Har bir API so'rovida cookie orqali joriy foydalanuvchini aniqlaymiz
    const currentUser = pathname.startsWith('/api/') ? getSessionUser(req, db) : null;

    // 3. Autentifikatsiya API
    if (pathname.startsWith('/api/auth/')) {
      const handled = await handleAuthRoutes(req, res, db, pathname, method, currentUser);
      if (handled) return;
    }

    // 4. Qolgan barcha /api/* endpointlar faqat login qilgan foydalanuvchilar uchun
    if (pathname.startsWith('/api/')) {
      if (!currentUser) {
        sendError(res, 401, 'Avval tizimga kiring (session topilmadi yoki muddati tugagan)');
        return;
      }

      // Rasm / PDF yuklash endpointi (lokalda disk, Vercel/Supabase da Storage)
      if (pathname === '/api/upload' && method === 'POST') {
        const body = await readJsonBody(req);
        try {
          const uploaded = await saveBase64Upload(body.dataUrl, body.filename);
          sendJson(res, 201, { ok: true, ...uploaded });
        } catch (err) {
          sendError(res, 400, err.message);
        }
        return;
      }

      if (await handleUsersAndBranchesRoutes(req, res, db, pathname, method, currentUser)) return;
      if (await handleContentRoutes(req, res, db, pathname, method, currentUser)) return;
      if (await handleAcademyRoutes(req, res, db, pathname, method, currentUser)) return;
      if (await handlePaymentRoutes(req, res, db, pathname, method, currentUser)) return;

      sendError(res, 404, 'API endpoint topilmadi');
      return;
    }

    // 5. Frontend sahifalar
    if (pathname === '/' || pathname === '/index.html') {
      serveStatic(res, 'index.html');
      return;
    }
    if (pathname === '/admin' || pathname === '/admin/' || pathname === '/login') {
      serveStatic(res, 'admin.html');
      return;
    }

    serveStatic(res, pathname.slice(1));
  } catch (err) {
    console.error('Server xatoligi:', err);
    if (!res.headersSent) {
      sendError(res, 500, err.message || 'Ichki server xatoligi');
    }
  }
});

server.listen(PORT, () => {
  console.log('');
  console.log('======================================================');
  console.log(`  IT O'quv Markazi & Payment Tizimi ishga tushdi!`);
  console.log(`  Baza rejimi: ${USE_SUPABASE ? 'SUPABASE (PostgreSQL + Storage)' : 'SQLite (lokal)'}`);
  console.log(`  Sayt:        http://localhost:${PORT}`);
  console.log(`  Admin Panel: http://localhost:${PORT}/admin`);
  console.log('======================================================');
  console.log('  Demo akkauntlar:');
  console.log('  - SuperAdmin:  superadmin  / Super123!');
  console.log('  - Admin:       admin       / Admin123!');
  console.log('  - Menejer:     menejer     / Menejer123! (Chilonzor)');
  console.log('  - Registrator: registrator / Reg123!');
  console.log('  - Kassir:      kassir      / Kassir123!');
  console.log('======================================================');
  console.log('');
});
