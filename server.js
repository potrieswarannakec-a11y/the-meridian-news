'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');
const {
  db,
  SESSION_TTL_MS,
  slugify,
  hashPassword,
  verifyPassword,
  createSession,
  getSessionAdmin,
  deleteSession,
  authenticateAdmin,
  exportPublicState,
  importPublicState
} = require('./db');

const STATE_BLOB_PREFIX = 'state/meridian-';
let lastStateTimestamp = 0;

async function syncToBlob() {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return;
  const { put, list, del } = await import('@vercel/blob');
  const state = exportPublicState();
  lastStateTimestamp = state.updatedAt;
  const key = `${STATE_BLOB_PREFIX}${state.updatedAt}.json`;
  const created = await put(key, JSON.stringify(state), {
    access: 'public',
    addRandomSuffix: true,
    contentType: 'application/json'
  });

  // Clean up older state snapshots in the background
  list({ prefix: STATE_BLOB_PREFIX })
    .then(({ blobs }) => {
      const oldUrls = blobs
        .filter((b) => b.url !== created.url)
        .map((b) => b.url);
      if (oldUrls.length > 0) return del(oldUrls);
    })
    .catch(() => {});
}

async function syncFromBlob() {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return;
  try {
    const { list } = await import('@vercel/blob');
    const { blobs } = await list({ prefix: STATE_BLOB_PREFIX });
    if (!blobs || blobs.length === 0) {
      await syncToBlob();
      return;
    }
    blobs.sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
    const latest = blobs[0];
    const res = await fetch(latest.url, { cache: 'no-store' });
    if (!res.ok) return;
    const parsed = await res.json();
    if (!parsed || (parsed.updatedAt && parsed.updatedAt < lastStateTimestamp)) {
      return;
    }
    if (parsed.updatedAt) lastStateTimestamp = parsed.updatedAt;
    importPublicState(parsed);
  } catch (err) {
    console.error('Blob state sync error:', err.message);
  }
}

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const BUNDLED_UPLOADS_DIR = path.join(__dirname, 'uploads');
const UPLOADS_DIR = process.env.UPLOADS_DIR
  ? path.resolve(process.env.UPLOADS_DIR)
  : process.env.VERCEL
  ? path.join('/tmp', 'meridian-uploads')
  : BUNDLED_UPLOADS_DIR;
const COOKIE_NAME = 'meridian_session';
const MAX_JSON_BYTES = 1024 * 1024; // 1 MB
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_CATEGORIES = [
  'World',
  'Technology',
  'Business',
  'Science',
  'Transit',
  'Sports',
  'Culture'
];

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
if (UPLOADS_DIR !== BUNDLED_UPLOADS_DIR && fs.existsSync(BUNDLED_UPLOADS_DIR)) {
  for (const file of fs.readdirSync(BUNDLED_UPLOADS_DIR)) {
    if (file.startsWith('sample-')) {
      const dest = path.join(UPLOADS_DIR, file);
      if (!fs.existsSync(dest)) {
        fs.copyFileSync(path.join(BUNDLED_UPLOADS_DIR, file), dest);
      }
    }
  }
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders
  });
  res.end(body);
}

function sendFile(res, filePath, cacheControl = 'no-cache') {
  fs.readFile(filePath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Server Error');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(content);
  });
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

function getAuthenticatedAdmin(req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[COOKIE_NAME];
  return getSessionAdmin(token);
}

function requireAdmin(req, res) {
  const admin = getAuthenticatedAdmin(req);
  if (!admin) {
    sendJson(res, 401, { error: 'Admin authentication required. Please sign in.' });
    return null;
  }
  return admin;
}

function readBodyBuffer(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        const err = new Error('Payload too large');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (!aborted) resolve(Buffer.concat(chunks));
    });

    req.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });
}

async function readJsonBody(req) {
  const buf = await readBodyBuffer(req, MAX_JSON_BYTES);
  if (buf.length === 0) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    const err = new Error('Invalid JSON body');
    err.statusCode = 400;
    throw err;
  }
}

function detectImageExtension(buf) {
  if (!buf || buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return '.png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return '.jpg';
  }
  // GIF: GIF87a or GIF89a
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return '.gif';
  }
  // WEBP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return '.webp';
  }
  return null;
}

function parseMultipartSingleFile(bodyBuf, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType || '');
  if (!match) return null;
  const boundary = `--${match[1] || match[2]}`;
  const boundaryBuf = Buffer.from(boundary);
  const headerSep = Buffer.from('\r\n\r\n');

  let pos = bodyBuf.indexOf(boundaryBuf);
  while (pos !== -1) {
    const start = pos + boundaryBuf.length;
    if (bodyBuf[start] === 0x2d && bodyBuf[start + 1] === 0x2d) {
      break; // closing boundary
    }
    const partStart = bodyBuf[start] === 0x0d && bodyBuf[start + 1] === 0x0a ? start + 2 : start;
    const nextBoundary = bodyBuf.indexOf(boundaryBuf, partStart);
    if (nextBoundary === -1) break;

    const partEnd =
      bodyBuf[nextBoundary - 2] === 0x0d && bodyBuf[nextBoundary - 1] === 0x0a
        ? nextBoundary - 2
        : nextBoundary;
    const part = bodyBuf.subarray(partStart, partEnd);
    const sepIdx = part.indexOf(headerSep);
    if (sepIdx !== -1) {
      const headersText = part.subarray(0, sepIdx).toString('utf8');
      const data = part.subarray(sepIdx + 4);
      const dispMatch = /filename="([^"]*)"/i.exec(headersText);
      if (dispMatch && data.length > 0) {
        const mimeMatch = /content-type:\s*([^\r\n;]+)/i.exec(headersText);
        return {
          filename: dispMatch[1],
          contentType: mimeMatch ? mimeMatch[1].trim().toLowerCase() : '',
          data
        };
      }
    }
    pos = nextBoundary;
  }
  return null;
}

function sanitizeImageUrl(rawUrl) {
  if (rawUrl === null || rawUrl === undefined) return '';
  const trimmed = String(rawUrl).trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/uploads/')) {
    const file = path.basename(trimmed);
    return `/uploads/${file}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function maybeDeleteLocalUpload(imageUrl) {
  if (!imageUrl) return;
  if (
    process.env.BLOB_READ_WRITE_TOKEN &&
    /^https:\/\/[^/]*\.blob\.vercel-storage\.com\//i.test(imageUrl)
  ) {
    import('@vercel/blob')
      .then(({ del }) => del(imageUrl))
      .catch(() => {});
    return;
  }
  if (!imageUrl.startsWith('/uploads/')) return;
  const filename = path.basename(imageUrl);
  // Keep bundled sample images safe
  if (filename.startsWith('sample-')) return;
  const refCount = db
    .prepare('SELECT COUNT(*) AS count FROM articles WHERE image_url = ?')
    .get(imageUrl).count;
  if (refCount > 0) return;
  const target = path.join(UPLOADS_DIR, filename);
  if (target.startsWith(UPLOADS_DIR) && fs.existsSync(target)) {
    fs.unlink(target, () => {});
  }
}

function normalizeArticlePayload(body) {
  const title = String(body.title || '').trim();
  const category = String(body.category || 'World').trim();
  const summary = String(body.summary || '').trim();
  const content = String(body.content || '').trim();
  const author = String(body.author || 'Editorial Desk').trim() || 'Editorial Desk';
  const imageUrl = sanitizeImageUrl(body.image_url);
  const imageCaption = String(body.image_caption || '').trim().slice(0, 300);
  const isFeatured = body.is_featured ? 1 : 0;
  const isBreaking = body.is_breaking ? 1 : 0;

  if (!title || title.length < 2) {
    return { error: 'Headline title must be at least 2 characters long.' };
  }
  if (title.length > 180) {
    return { error: 'Headline title must be 180 characters or fewer.' };
  }
  if (!summary || summary.length < 5) {
    return { error: 'Summary must be at least 5 characters long.' };
  }
  if (summary.length > 500) {
    return { error: 'Summary must be 500 characters or fewer.' };
  }
  if (!content || content.length < 10) {
    return { error: 'Article content must be at least 10 characters long.' };
  }
  const safeCategory = ALLOWED_CATEGORIES.includes(category) ? category : 'World';
  return {
    title,
    category: safeCategory,
    summary,
    content,
    author: author.slice(0, 80),
    image_url: imageUrl,
    image_caption: imageCaption,
    is_featured: isFeatured,
    is_breaking: isBreaking
  };
}

async function handleApi(req, res, urlObj) {
  const method = req.method;
  const pathname = urlObj.pathname;

  if (!pathname.startsWith('/api/auth/') && pathname !== '/api/upload') {
    await syncFromBlob();
  }

  // --- Auth endpoints ---
  if (method === 'GET' && pathname === '/api/auth/me') {
    const admin = getAuthenticatedAdmin(req);
    return sendJson(res, 200, {
      authenticated: Boolean(admin),
      admin: admin || null
    });
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    return (async () => {
      const body = await readJsonBody(req);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      if (!username || !password) {
        return sendJson(res, 400, { error: 'Please enter both username and password.' });
      }
      const admin = authenticateAdmin(username, password);
      if (!admin) {
        return sendJson(res, 401, { error: 'Invalid admin username or password.' });
      }
      const { token } = createSession(admin);
      const maxAge = Math.floor(SESSION_TTL_MS / 1000);
      return sendJson(
        res,
        200,
        { authenticated: true, admin },
        {
          'Set-Cookie': `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}`
        }
      );
    })();
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    const cookies = parseCookies(req.headers.cookie);
    deleteSession(cookies[COOKIE_NAME]);
    return sendJson(
      res,
      200,
      { ok: true },
      {
        'Set-Cookie': `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`
      }
    );
  }

  // --- Public categories ---
  if (method === 'GET' && pathname === '/api/categories') {
    const counts = db
      .prepare('SELECT category, COUNT(*) AS count FROM articles GROUP BY category')
      .all();
    const map = new Map(counts.map((r) => [r.category, Number(r.count)]));
    return sendJson(res, 200, {
      categories: ALLOWED_CATEGORIES.map((name) => ({ name, count: map.get(name) || 0 }))
    });
  }

  // --- Public news listing ---
  if (method === 'GET' && pathname === '/api/news') {
    const category = String(urlObj.searchParams.get('category') || '').trim();
    const search = String(urlObj.searchParams.get('search') || '').trim();
    const where = [];
    const params = [];

    if (category && category !== 'All') {
      where.push('a.category = ?');
      params.push(category);
    }
    if (search) {
      where.push('(a.title LIKE ? OR a.summary LIKE ? OR a.content LIKE ? OR a.author LIKE ?)');
      const like = `%${search}%`;
      params.push(like, like, like, like);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const articles = db
      .prepare(
        `SELECT a.id, a.title, a.slug, a.category, a.summary, a.author,
                a.image_url, a.image_caption, a.is_featured, a.is_breaking,
                a.views, a.created_at, a.updated_at,
                (SELECT COUNT(*) FROM comments c WHERE c.article_id = a.id) AS comment_count
         FROM articles a
         ${whereSql}
         ORDER BY a.is_featured DESC, a.created_at DESC, a.id DESC`
      )
      .all(...params);

    return sendJson(res, 200, { articles, categories: ALLOWED_CATEGORIES });
  }

  // --- Public single article ---
  const articleMatch = /^\/api\/news\/(\d+)$/.exec(pathname);
  if (method === 'GET' && articleMatch) {
    const id = Number(articleMatch[1]);
    const article = db.prepare('SELECT * FROM articles WHERE id = ?').get(id);
    if (!article) {
      return sendJson(res, 404, { error: 'Article not found.' });
    }
    db.prepare('UPDATE articles SET views = views + 1 WHERE id = ?').run(id);
    article.views += 1;

    const comments = db
      .prepare(
        'SELECT id, article_id, reader_name, body, created_at FROM comments WHERE article_id = ? ORDER BY created_at DESC, id DESC'
      )
      .all(id);

    const related = db
      .prepare(
        `SELECT id, title, category, image_url, author, created_at,
                (SELECT COUNT(*) FROM comments c WHERE c.article_id = articles.id) AS comment_count
         FROM articles
         WHERE id != ?
         ORDER BY (category = ?) DESC, created_at DESC
         LIMIT 3`
      )
      .all(id, article.category);

    return sendJson(res, 200, { article, comments, related });
  }

  // --- Public unrestricted client commenting ---
  const commentPostMatch = /^\/api\/news\/(\d+)\/comments$/.exec(pathname);
  if (method === 'POST' && commentPostMatch) {
    return (async () => {
      const articleId = Number(commentPostMatch[1]);
      const exists = db.prepare('SELECT id FROM articles WHERE id = ?').get(articleId);
      if (!exists) {
        return sendJson(res, 404, { error: 'Article not found.' });
      }
      const body = await readJsonBody(req);
      const readerName = String(body.reader_name || '').trim() || 'Guest Reader';
      const commentText = String(body.body || '').trim();

      if (readerName.length > 60) {
        return sendJson(res, 400, { error: 'Name must be 60 characters or fewer.' });
      }
      if (!commentText || commentText.length < 2) {
        return sendJson(res, 400, { error: 'Please write a comment before posting.' });
      }
      if (commentText.length > 1500) {
        return sendJson(res, 400, { error: 'Comment must be 1,500 characters or fewer.' });
      }

      const result = db
        .prepare('INSERT INTO comments (article_id, reader_name, body) VALUES (?, ?, ?)')
        .run(articleId, readerName, commentText);

      const comment = db
        .prepare('SELECT id, article_id, reader_name, body, created_at FROM comments WHERE id = ?')
        .get(Number(result.lastInsertRowid));
      await syncToBlob();

      return sendJson(res, 201, { comment });
    })();
  }

  // --- Admin-only image upload ---
  if (method === 'POST' && pathname === '/api/upload') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    return (async () => {
      const contentType = req.headers['content-type'] || '';
      const rawBody = await readBodyBuffer(req, MAX_UPLOAD_BYTES + 65536);

      let fileBuf = null;
      if (contentType.toLowerCase().includes('multipart/form-data')) {
        const parsed = parseMultipartSingleFile(rawBody, contentType);
        if (!parsed) {
          return sendJson(res, 400, { error: 'No image file found in upload request.' });
        }
        fileBuf = parsed.data;
      } else {
        fileBuf = rawBody;
      }

      if (!fileBuf || fileBuf.length === 0) {
        return sendJson(res, 400, { error: 'Uploaded file is empty.' });
      }
      if (fileBuf.length > MAX_UPLOAD_BYTES) {
        return sendJson(res, 413, { error: 'Image must be 10 MB or smaller.' });
      }

      const ext = detectImageExtension(fileBuf);
      if (!ext) {
        return sendJson(res, 400, {
          error: 'Only valid PNG, JPEG, GIF, or WebP images are allowed.'
        });
      }

      const filename = `${crypto.randomUUID()}${ext}`;
      if (process.env.BLOB_READ_WRITE_TOKEN) {
        const mimeByExt = {
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.gif': 'image/gif',
          '.webp': 'image/webp'
        };
        const { put } = await import('@vercel/blob');
        const blob = await put(`news/${filename}`, fileBuf, {
          access: 'public',
          contentType: mimeByExt[ext] || 'application/octet-stream'
        });
        return sendJson(res, 201, { url: blob.url, filename });
      }
      const targetPath = path.join(UPLOADS_DIR, filename);
      fs.writeFileSync(targetPath, fileBuf);
      return sendJson(res, 201, { url: `/uploads/${filename}`, filename });
    })();
  }

  // --- Admin-only create article ---
  if (method === 'POST' && pathname === '/api/news') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    return (async () => {
      const body = await readJsonBody(req);
      const data = normalizeArticlePayload(body);
      if (data.error) return sendJson(res, 400, { error: data.error });

      if (data.is_featured) {
        db.prepare('UPDATE articles SET is_featured = 0').run();
      }
      const slug = slugify(data.title);
      const result = db
        .prepare(
          `INSERT INTO articles (
             title, slug, category, summary, content, author,
             image_url, image_caption, is_featured, is_breaking
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          data.title,
          slug,
          data.category,
          data.summary,
          data.content,
          data.author,
          data.image_url,
          data.image_caption,
          data.is_featured,
          data.is_breaking
        );

      const article = db
        .prepare('SELECT * FROM articles WHERE id = ?')
        .get(Number(result.lastInsertRowid));
      await syncToBlob();
      return sendJson(res, 201, { article });
    })();
  }

  // --- Admin-only update article ---
  if (method === 'PUT' && articleMatch) {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    return (async () => {
      const id = Number(articleMatch[1]);
      const existing = db.prepare('SELECT * FROM articles WHERE id = ?').get(id);
      if (!existing) {
        return sendJson(res, 404, { error: 'Article not found.' });
      }
      const body = await readJsonBody(req);
      const data = normalizeArticlePayload(body);
      if (data.error) return sendJson(res, 400, { error: data.error });

      if (data.is_featured) {
        db.prepare('UPDATE articles SET is_featured = 0 WHERE id != ?').run(id);
      }

      db.prepare(
        `UPDATE articles
         SET title = ?, category = ?, summary = ?, content = ?, author = ?,
             image_url = ?, image_caption = ?, is_featured = ?, is_breaking = ?,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        data.title,
        data.category,
        data.summary,
        data.content,
        data.author,
        data.image_url,
        data.image_caption,
        data.is_featured,
        data.is_breaking,
        id
      );

      if (existing.image_url && existing.image_url !== data.image_url) {
        maybeDeleteLocalUpload(existing.image_url);
      }

      const article = db.prepare('SELECT * FROM articles WHERE id = ?').get(id);
      await syncToBlob();
      return sendJson(res, 200, { article });
    })();
  }

  // --- Admin-only delete article ---
  if (method === 'DELETE' && articleMatch) {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const id = Number(articleMatch[1]);
    const existing = db.prepare('SELECT image_url FROM articles WHERE id = ?').get(id);
    if (!existing) {
      return sendJson(res, 404, { error: 'Article not found.' });
    }
    db.prepare('DELETE FROM articles WHERE id = ?').run(id);
    maybeDeleteLocalUpload(existing.image_url);
    return syncToBlob().then(() => sendJson(res, 200, { ok: true }));
  }

  // --- Admin-only stats ---
  if (method === 'GET' && pathname === '/api/admin/stats') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const articles = db.prepare('SELECT COUNT(*) AS count, COALESCE(SUM(views), 0) AS views FROM articles').get();
    const comments = db.prepare('SELECT COUNT(*) AS count FROM comments').get();
    const categories = db.prepare('SELECT COUNT(DISTINCT category) AS count FROM articles').get();
    return sendJson(res, 200, {
      article_count: Number(articles.count),
      total_views: Number(articles.views),
      comment_count: Number(comments.count),
      category_count: Number(categories.count)
    });
  }

  // --- Admin-only all comments list ---
  if (method === 'GET' && pathname === '/api/admin/comments') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const comments = db
      .prepare(
        `SELECT c.id, c.article_id, c.reader_name, c.body, c.created_at,
                a.title AS article_title, a.category AS article_category
         FROM comments c
         JOIN articles a ON a.id = c.article_id
         ORDER BY c.created_at DESC, c.id DESC`
      )
      .all();
    return sendJson(res, 200, { comments });
  }

  // --- Admin-only delete comment ---
  const commentDeleteMatch = /^\/api\/comments\/(\d+)$/.exec(pathname);
  if (method === 'DELETE' && commentDeleteMatch) {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const id = Number(commentDeleteMatch[1]);
    const info = db.prepare('DELETE FROM comments WHERE id = ?').run(id);
    if (info.changes === 0) {
      return sendJson(res, 404, { error: 'Comment not found.' });
    }
    return syncToBlob().then(() => sendJson(res, 200, { ok: true }));
  }

  // --- Admin-only password change ---
  if (method === 'POST' && pathname === '/api/admin/password') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    return (async () => {
      const body = await readJsonBody(req);
      const currentPassword = String(body.current_password || '');
      const newPassword = String(body.new_password || '');
      if (newPassword.length < 6) {
        return sendJson(res, 400, { error: 'New password must be at least 6 characters long.' });
      }
      const row = db.prepare('SELECT password_hash FROM admins WHERE id = ?').get(admin.id);
      if (!row || !verifyPassword(currentPassword, row.password_hash)) {
        return sendJson(res, 400, { error: 'Current password is incorrect.' });
      }
      db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(
        hashPassword(newPassword),
        admin.id
      );
      return sendJson(res, 200, { ok: true });
    })();
  }

  return sendJson(res, 404, { error: 'API endpoint not found.' });
}

async function handleRequest(req, res) {
  try {
    const host = req.headers.host || `localhost:${PORT}`;
    const urlObj = new URL(req.url || '/', `http://${host}`);
    const pathname = urlObj.pathname;

    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, urlObj);
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    // Serve uploaded images safely
    if (pathname.startsWith('/uploads/')) {
      const filename = path.basename(decodeURIComponent(pathname.slice('/uploads/'.length)));
      const filePath = path.resolve(UPLOADS_DIR, filename);
      if (!filePath.startsWith(UPLOADS_DIR)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }
      sendFile(res, filePath, 'public, max-age=86400');
      return;
    }

    // Clean application page routes
    const routeMap = {
      '/': 'index.html',
      '/news': 'index.html',
      '/article': 'article.html',
      '/login': 'login.html',
      '/admin/login': 'admin-login.html',
      '/admin': 'admin.html'
    };

    if (routeMap[pathname]) {
      sendFile(res, path.join(PUBLIC_DIR, routeMap[pathname]));
      return;
    }

    if (/^\/article\/\d+$/.test(pathname)) {
      sendFile(res, path.join(PUBLIC_DIR, 'article.html'));
      return;
    }

    // Static assets in public/
    const safeRelative = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
    const assetPath = path.resolve(PUBLIC_DIR, `.${path.sep}${safeRelative}`);
    if (!assetPath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    if (fs.existsSync(assetPath) && fs.statSync(assetPath).isFile()) {
      sendFile(res, assetPath);
      return;
    }

    // Fallback 404 page
    sendFile(res, path.join(PUBLIC_DIR, 'index.html'));
  } catch (err) {
    const status = err.statusCode || 500;
    if (!res.headersSent) {
      sendJson(res, status, { error: status >= 500 ? 'Internal server error.' : err.message });
    }
  }
}

const server = http.createServer(handleRequest);

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`The Meridian News server running at http://localhost:${PORT}`);
    console.log(`  Reader Site : http://localhost:${PORT}/`);
    console.log(`  Access Gate : http://localhost:${PORT}/login`);
    console.log(`  Admin Login : http://localhost:${PORT}/admin/login`);
  });
}

handleRequest.server = server;
handleRequest.handleRequest = handleRequest;

module.exports = handleRequest;
