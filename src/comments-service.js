import { config } from './config.js';

// Per-db, per-user last-post timestamps for a light rate-limit. Keyed on the db
// instance via a WeakMap so each test's in-memory db is isolated, while a real
// server (one db) rate-limits per user across REST + MCP.
const rateState = new WeakMap();
function rateMapFor(db) {
  let m = rateState.get(db);
  if (!m) { m = new Map(); rateState.set(db, m); }
  return m;
}

export function listCategories(db) {
  return db.prepare(`
    SELECT cat.id, cat.key, cat.name, cat.description, cat.icon, cat.color,
           (SELECT COUNT(*) FROM comments c WHERE c.category_id = cat.id) AS count
    FROM categories cat ORDER BY cat.id`).all();
}

export function resolveCategory(db, keyOrName) {
  if (!keyOrName) return db.prepare("SELECT * FROM categories WHERE key='general'").get();
  return db.prepare('SELECT * FROM categories WHERE key = ? OR name = ? COLLATE NOCASE').get(keyOrName, keyOrName);
}

function inferSentiment(rating) {
  if (rating >= 4) return 'positive';
  if (rating <= 2) return 'negative';
  return 'neutral';
}

export function hydrate(db, id) {
  const row = db.prepare(`
    SELECT c.id, c.body, c.rating, c.sentiment, c.product, c.region, c.likes, c.is_pinned, c.source, c.created_at,
           u.display_name, u.role, u.avatar_color,
           cat.key AS category_key, cat.name AS category, cat.color AS category_color
    FROM comments c
    JOIN users u ON u.id = c.user_id
    JOIN categories cat ON cat.id = c.category_id
    WHERE c.id = ?`).get(id);
  row.tags = db.prepare('SELECT t.label FROM comment_tags ct JOIN tags t ON t.id = ct.tag_id WHERE ct.comment_id = ?')
    .all(id).map((x) => x.label);
  return row;
}

// Creates a comment, emits comment:new on the bus, returns the hydrated row.
export function createComment(db, bus, { userId, category, body, rating, product, region, tags, source }) {
  const text = String(body || '').trim();
  if (!text) { const e = new Error('comment body is required'); e.code = 'BAD_INPUT'; throw e; }
  if (text.length > config.bodyMaxLen) { const e = new Error(`comment exceeds ${config.bodyMaxLen} characters`); e.code = 'TOO_LONG'; throw e; }
  const cat = resolveCategory(db, category);
  if (!cat) { const e = new Error('unknown category'); e.code = 'NO_CATEGORY'; throw e; }
  const r = rating == null ? null : Math.max(1, Math.min(5, Math.round(Number(rating))));
  const sentiment = r == null ? 'neutral' : inferSentiment(r);

  // light per-user rate-limit (keeps the wall sane if an agent loops)
  const rl = rateMapFor(db);
  const now = Date.now();
  if (now - (rl.get(userId) || 0) < config.postRateLimitMs) {
    const e = new Error('posting too fast — please wait a moment'); e.code = 'RATE_LIMIT'; throw e;
  }

  const info = db.prepare(`INSERT INTO comments
    (user_id,category_id,body,rating,sentiment,product,region,likes,is_pinned,source,created_at)
    VALUES (?,?,?,?,?,?,?,0,0,?,?)`).run(
    userId, cat.id, text, r, sentiment, product || null, region || null, source || 'web', new Date().toISOString());
  rl.set(userId, now);

  if (Array.isArray(tags)) {
    const sel = db.prepare('SELECT id FROM tags WHERE label = ?');
    const ins = db.prepare('INSERT INTO tags (label) VALUES (?)');
    const link = db.prepare('INSERT OR IGNORE INTO comment_tags (comment_id, tag_id) VALUES (?,?)');
    for (const t of tags.slice(0, 5)) {
      const label = String(t).trim().toLowerCase().slice(0, 30);
      if (!label) continue;
      const row = sel.get(label) || { id: ins.run(label).lastInsertRowid };
      link.run(info.lastInsertRowid, row.id);
    }
  }
  const hydrated = hydrate(db, info.lastInsertRowid);
  if (bus) bus.emit('comment:new', hydrated);
  return hydrated;
}

export function listComments(db, { categoryKey, limit = 20, offset = 0, sort = 'new' } = {}) {
  const where = categoryKey ? 'WHERE cat.key = @categoryKey' : '';
  const order = sort === 'top' ? 'c.likes DESC, c.id DESC' : 'c.is_pinned DESC, c.id DESC';
  const rows = db.prepare(`
    SELECT c.id, c.body, c.rating, c.sentiment, c.product, c.region, c.likes, c.is_pinned, c.source, c.created_at,
           u.display_name, u.role, u.avatar_color, cat.key AS category_key, cat.name AS category, cat.color AS category_color
    FROM comments c
    JOIN users u ON u.id = c.user_id
    JOIN categories cat ON cat.id = c.category_id
    ${where}
    ORDER BY ${order} LIMIT @limit OFFSET @offset`).all({
    categoryKey,
    limit: Math.min(Number(limit) || 20, 100),
    offset: Number(offset) || 0,
  });
  for (const row of rows) {
    row.tags = db.prepare('SELECT t.label FROM comment_tags ct JOIN tags t ON t.id = ct.tag_id WHERE ct.comment_id = ?')
      .all(row.id).map((x) => x.label);
  }
  return rows;
}

export function getStats(db) {
  const total = db.prepare('SELECT COUNT(*) c FROM comments').get().c;
  const sentiment = db.prepare('SELECT sentiment, COUNT(*) c FROM comments GROUP BY sentiment').all();
  const byCategory = db.prepare(`
    SELECT cat.name, cat.color, COUNT(c.id) c
    FROM categories cat LEFT JOIN comments c ON c.category_id = cat.id
    GROUP BY cat.id ORDER BY c DESC`).all();
  const trendingTags = db.prepare(`
    SELECT t.label, COUNT(*) c FROM comment_tags ct JOIN tags t ON t.id = ct.tag_id
    GROUP BY t.id ORDER BY c DESC LIMIT 10`).all();
  const topRegions = db.prepare(`
    SELECT region, COUNT(*) c FROM comments WHERE region IS NOT NULL
    GROUP BY region ORDER BY c DESC LIMIT 6`).all();
  const avgRating = db.prepare('SELECT ROUND(AVG(rating),2) a FROM comments WHERE rating IS NOT NULL').get().a;
  const weekAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const thisWeek = db.prepare('SELECT COUNT(*) c FROM comments WHERE created_at >= ?').get(weekAgo).c;
  const contributors = db.prepare(`
    SELECT u.display_name, u.avatar_color, COUNT(*) c
    FROM comments cm JOIN users u ON u.id = cm.user_id
    GROUP BY u.id ORDER BY c DESC LIMIT 5`).all();
  return { total, sentiment, byCategory, trendingTags, topRegions, avgRating, thisWeek, contributors };
}
