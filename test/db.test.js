import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';

test('openDb creates all tables and supports a round-trip insert', () => {
  const db = openDb(':memory:');
  const tables = db.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
  ).all().map((r) => r.name);
  for (const t of ['users', 'categories', 'comments', 'tags', 'comment_tags', 'sessions']) {
    assert.ok(tables.includes(t), `missing table ${t}`);
  }
  const info = db.prepare(
    "INSERT INTO users (username, display_name, role, avatar_color, password_hash, created_at) VALUES (?,?,?,?,?,?)"
  ).run('alice', 'Alice', 'customer', '#E61A27', 'x', new Date().toISOString());
  assert.equal(info.changes, 1);
  const row = db.prepare('SELECT username FROM users WHERE id = ?').get(info.lastInsertRowid);
  assert.equal(row.username, 'alice');
});
