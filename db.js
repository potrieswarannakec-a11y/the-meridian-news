'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : process.env.VERCEL
  ? path.join('/tmp', 'meridian-data')
  : path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'news.db');
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function getSessionSecret() {
  const raw = [
    process.env.SESSION_SECRET || 'meridian-default-secret',
    process.env.ADMIN_USERNAME || 'admin',
    process.env.ADMIN_PASSWORD || 'admin123',
    process.env.BLOB_READ_WRITE_TOKEN || 'local'
  ].join('|');
  return crypto.createHash('sha256').update(raw).digest();
}

fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const actualBuf = crypto.scryptSync(String(password), salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT 'Newsroom Editor',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      admin_id INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS articles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      summary TEXT NOT NULL,
      content TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT 'Editorial Desk',
      image_url TEXT,
      image_caption TEXT DEFAULT '',
      is_featured INTEGER NOT NULL DEFAULT 0,
      is_breaking INTEGER NOT NULL DEFAULT 0,
      views INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      article_id INTEGER NOT NULL,
      reader_name TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_articles_created_at ON articles(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_articles_category ON articles(category);
    CREATE INDEX IF NOT EXISTS idx_comments_article_id ON comments(article_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
  `);
}

function slugify(title) {
  const base = String(title)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 72) || 'story';
  return `${base}-${crypto.randomBytes(3).toString('hex')}`;
}

function seedDefaults() {
  const adminCount = db.prepare('SELECT COUNT(*) AS count FROM admins').get().count;
  if (adminCount === 0) {
    const defaultUser = process.env.ADMIN_USERNAME || 'admin';
    const defaultPass = process.env.ADMIN_PASSWORD || 'admin123';
    db.prepare(
      'INSERT INTO admins (username, password_hash, display_name) VALUES (?, ?, ?)'
    ).run(defaultUser, hashPassword(defaultPass), 'Chief Editor');
  }

  const articleCount = db.prepare('SELECT COUNT(*) AS count FROM articles').get().count;
  if (articleCount === 0) {
    const seedArticles = [
      {
        title: 'Coastal Grid Milestone: Offshore Wind Surpasses Morning Demand Along Eastern Corridor',
        category: 'World',
        summary:
          'Utility operators report that newly commissioned turbine arrays delivered 104 percent of peak morning electricity demand across three coastal municipalities before noon.',
        content: [
          'A corridor of three coastal cities reached a quiet energy milestone early Tuesday morning as offshore wind farms generated more electricity than homes, hospitals, and electric ferries consumed between 5:30 a.m. and 10:15 a.m.',
          'Grid engineers attributed the record output to steady northwesterly winds paired with newly activated battery storage substations along the harborfront. Rather than curtailing excess power, operators routed surplus megawatts directly into municipal charging depots and regional reserves.',
          '"Ten years ago, balancing this much variable generation felt theoretical," said Maya Lindholm, director of regional grid operations. "Today the forecasting software updates every ninety seconds and our operators treat offshore wind as the anchor resource."',
          'Municipal officials note that wholesale electricity prices dipped to their lowest autumn reading in seven years during the four-hour window. Small businesses near the ferry terminal say predictable off-peak power rates are already encouraging longer refrigeration and transit schedules.',
          'Independent analysts caution that winter calm spells will still require firm backup power and cross-regional transmission upgrades, both of which remain under construction through next year.'
        ].join('\n\n'),
        author: 'Hannah Mercer',
        image_url: '/uploads/sample-energy.jpg',
        image_caption: 'Offshore wind turbines operate off the coastal skyline during golden hour as a passenger ferry crosses the harbor.',
        is_featured: 1,
        is_breaking: 1,
        hoursAgo: 2
      },
      {
        title: 'Open-Source Robotics Lab Cuts Fine-Tuning Time for Hospital Assistive Arms in Half',
        category: 'Technology',
        summary:
          'Researchers published a lightweight vision-and-motion dataset allowing small clinics to safely train robotic arms for routine laboratory sorting tasks.',
        content: [
          'A cross-university robotics team has released a new open-source control framework that dramatically lowers the hardware and time needed to adapt precision robotic arms for medical lab environments.',
          'Previously, calibrating an arm to handle unfamiliar vials, trays, or sterile packaging required days of simulated rehearsals on costly server clusters. Using the new modular training pipeline, technicians captured fewer than forty human demonstrations and achieved reliable grasping within an afternoon.',
          'Lead researcher Dr. Rajesh Nair emphasized that human oversight remains central to every deployment. "These systems are built to handle repetitive sorting and transfer routines so lab specialists can focus on diagnostics and patient care."',
          'Three regional hospitals plan to pilot the toolkit next quarter inside non-clinical supply rooms before evaluating broader adoption.'
        ].join('\n\n'),
        author: 'David Okonkwo',
        image_url: '/uploads/sample-tech.jpg',
        image_caption: 'Engineers test calibrated motion sequences on an assistive robotic arm inside the research facility.',
        is_featured: 0,
        is_breaking: 0,
        hoursAgo: 5
      },
      {
        title: 'Electric High-Speed Rail Expansion Launches Early Morning Express Service Across Downtown Hub',
        category: 'Transit',
        summary:
          'Commuters stepped onto quieter, zero-emission express trains today as the modernized glass-roofed terminal opened two additional regional platforms.',
        content: [
          'Morning rush hour looked noticeably calmer at Central Union Hub on Tuesday as the city unveiled two expanded platforms dedicated exclusively to electric high-speed commuter rail.',
          'Running every twelve minutes between suburban park-and-ride stations and the financial district, the new trains trim up to nineteen minutes off peak end-to-end travel times while accommodating 35 percent more passengers per departure.',
          'Transit planners designed the station concourse with wide daylight-filled walkways, real-time carriage crowding boards, and direct indoor transfers to local bus rapid transit lines.',
          'First-day riders praised the quieter cabins and reliable arrival timing. City hall projects annual weekday ridership along the corridor will climb past 140,000 trips by spring.'
        ].join('\n\n'),
        author: 'Claire Sato',
        image_url: '/uploads/sample-transit.jpg',
        image_caption: 'An electric high-speed commuter train arrives at the newly expanded downtown transit hub during morning rush hour.',
        is_featured: 0,
        is_breaking: 0,
        hoursAgo: 9
      },
      {
        title: 'City Championship Finale Draws Record Evening Crowd for Electric 400-Meter Showdown',
        category: 'Sports',
        summary:
          'More than 48,000 spectators packed the stadium under floodlights as defending champion Tessa Brooks edged out a blistering final-stretch challenge.',
        content: [
          'A roaring sellout crowd watched one of the tightest finishes in tournament history Tuesday night as Tessa Brooks held off three challengers over the final forty meters to claim the 400-meter crown in 49.18 seconds.',
          'Running from lane five under crisp autumn air, Brooks opened conservatively through the first bend before accelerating cleanly along the back straight. Challenger Nadia Kouri closed the gap down the final stretch, finishing just nine hundredths of a second behind for a personal best.',
          '"You could feel the entire upper deck lift on the final curve," Brooks told reporters tracksides. "I just focused on staying loose and trusting the kick."',
          'Event organizers confirmed the 48,400 attendance figure sets a new municipal record for a standalone track-and-field evening meet.'
        ].join('\n\n'),
        author: 'Marcus Bennett',
        image_url: '/uploads/sample-sports.jpg',
        image_caption: 'Sprinters surge toward the finish line under evening floodlights before a packed stadium crowd.',
        is_featured: 0,
        is_breaking: 0,
        hoursAgo: 14
      }
    ];

    const insertArticle = db.prepare(`
      INSERT INTO articles (
        title, slug, category, summary, content, author,
        image_url, image_caption, is_featured, is_breaking, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?), datetime('now', ?))
    `);

    const insertComment = db.prepare(`
      INSERT INTO comments (article_id, reader_name, body, created_at)
      VALUES (?, ?, ?, datetime('now', ?))
    `);

    for (const item of seedArticles) {
      const offset = `-${item.hoursAgo} hours`;
      const result = insertArticle.run(
        item.title,
        slugify(item.title),
        item.category,
        item.summary,
        item.content,
        item.author,
        item.image_url,
        item.image_caption,
        item.is_featured,
        item.is_breaking,
        offset,
        offset
      );

      const articleId = Number(result.lastInsertRowid);
      if (item.category === 'World') {
        insertComment.run(
          articleId,
          'Elena R.',
          'Fantastic to see battery substations finally storing the morning surplus instead of shutting turbines down.',
          '-1 hours'
        );
        insertComment.run(
          articleId,
          'Sam Patel',
          'Curious how the winter calm periods will affect local rates next quarter. Solid, balanced reporting.',
          '-40 minutes'
        );
      } else if (item.category === 'Technology') {
        insertComment.run(
          articleId,
          'Dr. Lin',
          'Releasing the demonstration dataset openly is huge for smaller university and hospital labs.',
          '-3 hours'
        );
      } else if (item.category === 'Transit') {
        insertComment.run(
          articleId,
          'Jordan M.',
          'Took the 7:48 express this morning—saved almost 20 minutes and the platform signage was super clear.',
          '-2 hours'
        );
      }
    }
  }
}

initSchema();
seedDefaults();

function createSession(admin) {
  const adminObj = typeof admin === 'object' ? admin : { id: admin, username: 'admin', display_name: 'Chief Editor' };
  const payload = {
    id: adminObj.id,
    username: adminObj.username,
    display_name: adminObj.display_name || 'Chief Editor',
    exp: Date.now() + SESSION_TTL_MS
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return { token: `${encoded}.${sig}`, expiresAt: payload.exp };
}

function getSessionAdmin(token) {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx === -1) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload || !payload.exp || payload.exp <= Date.now()) return null;
    return {
      id: payload.id,
      username: payload.username,
      display_name: payload.display_name || 'Chief Editor'
    };
  } catch {
    return null;
  }
}

function deleteSession() {
  // Stateless HMAC sessions are cleared on the client via Max-Age=0 cookie
}

function exportPublicState() {
  const articles = db.prepare('SELECT * FROM articles ORDER BY id ASC').all();
  const comments = db.prepare('SELECT * FROM comments ORDER BY id ASC').all();
  return {
    version: 1,
    updatedAt: Date.now(),
    articles,
    comments
  };
}

function importPublicState(state) {
  if (!state || !Array.isArray(state.articles) || !Array.isArray(state.comments)) return;
  db.exec('BEGIN IMMEDIATE;');
  try {
    db.exec('DELETE FROM comments; DELETE FROM articles;');
    const insertArticle = db.prepare(`
      INSERT INTO articles (
        id, title, slug, category, summary, content, author,
        image_url, image_caption, is_featured, is_breaking, views, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const a of state.articles) {
      insertArticle.run(
        a.id,
        a.title,
        a.slug,
        a.category,
        a.summary,
        a.content,
        a.author,
        a.image_url || '',
        a.image_caption || '',
        a.is_featured ? 1 : 0,
        a.is_breaking ? 1 : 0,
        Number(a.views) || 0,
        a.created_at,
        a.updated_at
      );
    }

    const insertComment = db.prepare(`
      INSERT INTO comments (id, article_id, reader_name, body, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const c of state.comments) {
      insertComment.run(c.id, c.article_id, c.reader_name, c.body, c.created_at);
    }

    const maxArtId = state.articles.reduce((m, a) => Math.max(m, Number(a.id) || 0), 0);
    const maxComId = state.comments.reduce((m, c) => Math.max(m, Number(c.id) || 0), 0);
    db.prepare("DELETE FROM sqlite_sequence WHERE name IN ('articles', 'comments')").run();
    if (maxArtId > 0) {
      db.prepare("INSERT INTO sqlite_sequence (name, seq) VALUES ('articles', ?)").run(maxArtId);
    }
    if (maxComId > 0) {
      db.prepare("INSERT INTO sqlite_sequence (name, seq) VALUES ('comments', ?)").run(maxComId);
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

function authenticateAdmin(username, password) {
  const row = db
    .prepare('SELECT id, username, password_hash, display_name FROM admins WHERE username = ?')
    .get(String(username || '').trim());
  if (!row) return null;
  if (!verifyPassword(password, row.password_hash)) return null;
  return {
    id: row.id,
    username: row.username,
    display_name: row.display_name
  };
}

module.exports = {
  db,
  SESSION_TTL_MS,
  hashPassword,
  verifyPassword,
  slugify,
  createSession,
  getSessionAdmin,
  deleteSession,
  authenticateAdmin,
  exportPublicState,
  importPublicState
};
