const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { isSupabaseEnabled, uploadToSupabaseStorage } = require('./supabase');

const UPLOADS_DIR = path.join(__dirname, '..', 'data', 'uploads');

const ALLOWED_MIME_TYPES = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'application/pdf': '.pdf',
};

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

function ensureUploadsDir() {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

/**
 * Data URL yoki sof base64 faylni xavfsiz tekshirib diskka saqlaydi.
 * Qaytaradi: { url: '/uploads/<filename>', filename, mimeType, size }
 */
function saveBase64Upload(dataUrl, originalName = '') {
  ensureUploadsDir();

  if (typeof dataUrl !== 'string' || !dataUrl.includes(',')) {
    throw new Error('Fayl ma‘lumoti noto‘g‘ri formatda');
  }

  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error('Faqat rasm (JPG, PNG, WEBP, GIF) yoki PDF fayl yuklash mumkin');
  }

  const mimeType = match[1].toLowerCase().trim();
  const ext = ALLOWED_MIME_TYPES[mimeType];
  if (!ext) {
    throw new Error('Ruxsat etilmagan fayl turi. Faqat JPG, PNG, WEBP, GIF yoki PDF');
  }

  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0) {
    throw new Error('Fayl bo‘sh');
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('Fayl hajmi 5 MB dan oshmasligi kerak');
  }

  const safePrefix = String(originalName || 'file')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 20) || 'file';
  const filename = `${safePrefix}-${crypto.randomUUID()}${ext}`;

  // Agar Supabase sozlangan bo'lsa -> Supabase Storage ga yuklaymiz
  if (isSupabaseEnabled()) {
    return uploadToSupabaseStorage(filename, buffer, mimeType).then((publicUrl) => ({
      url: publicUrl,
      filename,
      mimeType,
      size: buffer.length,
    }));
  }

  const fullPath = path.join(UPLOADS_DIR, filename);
  fs.writeFileSync(fullPath, buffer);

  return {
    url: `/uploads/${filename}`,
    filename,
    mimeType,
    size: buffer.length,
  };
}

function getMimeByExt(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const map = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.pdf': 'application/pdf',
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
  };
  return map[ext] || 'application/octet-stream';
}

function serveUploadedFile(res, filename) {
  // Path traversal hujumidan himoya
  const safeName = path.basename(filename);
  const fullPath = path.join(UPLOADS_DIR, safeName);
  if (!fullPath.startsWith(UPLOADS_DIR) || !fs.existsSync(fullPath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Fayl topilmadi');
    return;
  }

  const mime = getMimeByExt(fullPath);
  const stream = fs.createReadStream(fullPath);
  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
  });
  stream.pipe(res);
}

module.exports = {
  UPLOADS_DIR,
  ensureUploadsDir,
  saveBase64Upload,
  getMimeByExt,
  serveUploadedFile,
};
