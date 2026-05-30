import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeTestDb } from './helpers.js';
import { seed } from '../src/seed.js';

test('seed populates categories, users, and hundreds of comments deterministically', () => {
  const db = makeTestDb();
  seed(db, { sccaCount: 12, sccaPassword: 'pw', commentCount: 270 });

  const cats = db.prepare('SELECT COUNT(*) c FROM categories').get().c;
  assert.equal(cats, 9, 'expected 8 categories + General');

  const users = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  assert.ok(users >= 40, `expected >= 40 users, got ${users}`);

  const comments = db.prepare('SELECT COUNT(*) c FROM comments').get().c;
  assert.ok(comments >= 250, `expected >= 250 comments, got ${comments}`);

  const scca1 = db.prepare("SELECT * FROM users WHERE username='scca1'").get();
  assert.ok(scca1 && scca1.password_hash, 'scca1 should have a password');

  // deterministic content: same seed -> identical first comment body
  const db2 = makeTestDb();
  seed(db2, { sccaCount: 12, sccaPassword: 'pw', commentCount: 270 });
  const first1 = db.prepare('SELECT body FROM comments ORDER BY id LIMIT 1').get().body;
  const first2 = db2.prepare('SELECT body FROM comments ORDER BY id LIMIT 1').get().body;
  assert.equal(first1, first2, 'seed content must be deterministic');

  // every comment has a valid sentiment
  const bad = db.prepare(
    "SELECT COUNT(*) c FROM comments WHERE sentiment NOT IN ('positive','neutral','negative')"
  ).get().c;
  assert.equal(bad, 0);

  // no unsubstituted template slots leaked into bodies
  const leaks = db.prepare("SELECT COUNT(*) c FROM comments WHERE body LIKE '%{p}%' OR body LIKE '%{r}%'").get().c;
  assert.equal(leaks, 0, 'all {p}/{r} slots substituted');
});
