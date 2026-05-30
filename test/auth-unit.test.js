import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeTestDb } from './helpers.js';
import {
  findOrCreateByName, signInWithPassword, getUserByToken, createUser,
} from '../src/auth.js';

test('findOrCreateByName creates then returns the same user', () => {
  const db = makeTestDb();
  const a = findOrCreateByName(db, 'Li Wei');
  assert.ok(a.user.id);
  assert.ok(a.token);
  assert.equal(a.user.display_name, 'Li Wei');
  const b = findOrCreateByName(db, 'Li Wei');
  assert.equal(b.user.id, a.user.id, 'same display name reuses the account');
});

test('signInWithPassword validates credentials', () => {
  const db = makeTestDb();
  createUser(db, { username: 'scca1', display_name: 'CIO One', role: 'cio', password: 'pw' });
  const ok = signInWithPassword(db, 'scca1', 'pw');
  assert.ok(ok.token);
  assert.throws(() => signInWithPassword(db, 'scca1', 'wrong'), /invalid/i);
  assert.throws(() => signInWithPassword(db, 'nope', 'pw'), /invalid/i);
});

test('getUserByToken resolves the session user', () => {
  const db = makeTestDb();
  const { token, user } = findOrCreateByName(db, 'Mei');
  const found = getUserByToken(db, token);
  assert.equal(found.id, user.id);
  assert.equal(getUserByToken(db, 'bogus'), null);
});
