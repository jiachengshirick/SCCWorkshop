import { openDb } from './db.js';
import { config } from './config.js';
import { createUser } from './auth.js';
import { CATEGORIES, PRODUCTS, REGIONS, TAGS, FRAGMENTS } from './data/content.js';
import { PERSONAS, makeSccaAccounts } from './data/personas.js';

// mulberry32 — deterministic PRNG (content is reproducible across deploys).
function rng(seedInt) {
  let a = seedInt >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (rnd, arr) => arr[Math.floor(rnd() * arr.length)];
const SENTIMENTS = ['positive', 'neutral', 'negative'];

export function seed(db, opts = {}) {
  const sccaCount = opts.sccaCount ?? config.sccaAccountCount;
  const sccaPassword = opts.sccaPassword ?? config.sccaAccountPassword;
  const commentCount = opts.commentCount ?? 270;
  const rnd = rng(20260530);
  // Timestamps are spread over the prior ~6 weeks relative to seed time, so the
  // "this week" dashboard stat is always meaningful regardless of deploy date.
  const nowMs = Date.now();

  const tx = db.transaction(() => {
    // categories
    const insCat = db.prepare('INSERT INTO categories (key,name,description,icon,color) VALUES (@key,@name,@description,@icon,@color)');
    const catId = {};
    for (const c of CATEGORIES) {
      insCat.run(c);
      catId[c.key] = db.prepare('SELECT id FROM categories WHERE key=?').get(c.key).id;
    }

    // tags
    const tagId = {};
    for (const label of TAGS) {
      const i = db.prepare('INSERT INTO tags (label) VALUES (?)').run(label);
      tagId[label] = i.lastInsertRowid;
    }

    // users: personas + scca workshop accounts
    const users = [];
    PERSONAS.forEach((p, i) => {
      users.push(createUser(db, { username: `user${i + 1}`, display_name: p.display_name, role: p.role }));
    });
    for (const acc of makeSccaAccounts(sccaCount, sccaPassword)) {
      users.push(createUser(db, acc));
    }

    // comments
    const keys = CATEGORIES.map((c) => c.key);
    const insC = db.prepare(`INSERT INTO comments
      (user_id,category_id,body,rating,sentiment,product,region,likes,is_pinned,source,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
    const insCT = db.prepare('INSERT OR IGNORE INTO comment_tags (comment_id, tag_id) VALUES (?,?)');

    for (let i = 0; i < commentCount; i++) {
      const key = pick(rnd, keys);
      const sentiment = pick(rnd, SENTIMENTS);
      const pool = FRAGMENTS[key][sentiment];
      const product = pick(rnd, PRODUCTS);
      const region = pick(rnd, REGIONS);
      const body = pick(rnd, pool).replaceAll('{p}', product).replaceAll('{r}', region);
      const rating = sentiment === 'positive' ? 4 + Math.round(rnd())
        : sentiment === 'neutral' ? 3
          : 1 + Math.round(rnd());
      const author = users[Math.floor(rnd() * users.length)];
      const ageMs = Math.floor(rnd() * 42 * 24 * 3600 * 1000); // within ~6 weeks
      const createdAt = new Date(nowMs - ageMs).toISOString();
      const info = insC.run(
        author.id, catId[key], body, rating, sentiment, product, region,
        Math.floor(rnd() * 40), rnd() < 0.03 ? 1 : 0, 'seed', createdAt
      );
      const nTags = Math.floor(rnd() * 3); // 0–2 tags
      for (let t = 0; t < nTags; t++) insCT.run(info.lastInsertRowid, tagId[pick(rnd, TAGS)]);
    }
  });
  tx();
  return { ok: true };
}

// CLI entry: node src/seed.js
if (import.meta.url === `file://${process.argv[1]}`) {
  const db = openDb(config.dbPath);
  if (config.seedReset) {
    db.exec('DELETE FROM comment_tags; DELETE FROM comments; DELETE FROM sessions; DELETE FROM tags; DELETE FROM users; DELETE FROM categories;');
  }
  const existing = db.prepare('SELECT COUNT(*) c FROM comments').get().c;
  if (existing > 0 && !config.seedReset) {
    console.log(`DB already seeded (${existing} comments). Set SEED_RESET=true to reseed.`);
    process.exit(0);
  }
  seed(db);
  console.log('Seeded:', db.prepare('SELECT COUNT(*) c FROM comments').get().c, 'comments,',
    db.prepare('SELECT COUNT(*) c FROM users').get().c, 'users.');
}
