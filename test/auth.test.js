import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeTestDb, withServer } from './helpers.js';
import { createApp } from '../src/app.js';
import { EventBus } from '../src/realtime.js';

function appFor(db) { return createApp({ db, bus: new EventBus() }); }

test('POST /api/auth/join creates a user and returns a token', async () => {
  const db = makeTestDb();
  const { url, close } = await withServer(appFor(db));
  const res = await fetch(`${url}/api/auth/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Li Wei' }),
  });
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.ok(json.token);
  assert.equal(json.user.display_name, 'Li Wei');
  await close();
});

test('POST /api/auth/join with empty name -> 400', async () => {
  const db = makeTestDb();
  const { url, close } = await withServer(appFor(db));
  const res = await fetch(`${url}/api/auth/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: '' }),
  });
  assert.equal(res.status, 400);
  await close();
});

test('register then login with password works; bad password -> 401', async () => {
  const db = makeTestDb();
  const { url, close } = await withServer(appFor(db));
  const reg = await fetch(`${url}/api/auth/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Boss Lady', username: 'boss', password: 'secret' }),
  });
  assert.equal(reg.status, 200);
  const good = await fetch(`${url}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'boss', password: 'secret' }),
  });
  assert.equal(good.status, 200);
  const bad = await fetch(`${url}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'boss', password: 'nope' }),
  });
  assert.equal(bad.status, 401);
  await close();
});
