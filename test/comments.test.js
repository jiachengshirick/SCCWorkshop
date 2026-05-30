import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeTestDb, withServer } from './helpers.js';
import { createApp } from '../src/app.js';
import { EventBus } from '../src/realtime.js';
import { seed } from '../src/seed.js';

test('POST /api/comments requires auth, then creates + lists (Chinese, no category -> General)', async () => {
  const db = makeTestDb();
  seed(db, { sccaCount: 2, sccaPassword: 'pw', commentCount: 10 });
  const bus = new EventBus();
  const events = [];
  bus.on('comment:new', (c) => events.push(c));
  const { url, close } = await withServer(createApp({ db, bus }));

  // no auth -> 401
  let res = await fetch(`${url}/api/comments`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ body: 'hi' }),
  });
  assert.equal(res.status, 401);

  // join then post a Chinese body with no category
  const { token } = await (await fetch(`${url}/api/auth/join`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Demo' }),
  })).json();
  res = await fetch(`${url}/api/comments`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ body: '大家好' }),
  });
  assert.equal(res.status, 201);
  const created = await res.json();
  assert.equal(created.body, '大家好');
  assert.equal(created.category, 'General');
  assert.equal(events.length, 1, 'comment:new emitted');

  // body too long -> 413
  res = await fetch(`${url}/api/comments`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ body: 'x'.repeat(501) }),
  });
  assert.equal(res.status, 413);

  // unknown category -> 404
  res = await fetch(`${url}/api/comments`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ body: 'hi', category: 'does-not-exist' }),
  });
  assert.equal(res.status, 404);

  // list
  const list = await (await fetch(`${url}/api/comments?limit=5`)).json();
  assert.ok(Array.isArray(list.comments) && list.comments.length > 0);
  await close();
});

test('rapid posting by the same user is rate-limited (429)', async () => {
  const db = makeTestDb();
  seed(db, { sccaCount: 1, sccaPassword: 'pw', commentCount: 5 });
  const { url, close } = await withServer(createApp({ db, bus: new EventBus() }));
  const { token } = await (await fetch(`${url}/api/auth/join`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Spammer' }),
  })).json();
  const post = (body) => fetch(`${url}/api/comments`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ body }),
  });
  const first = await post('first message');
  const second = await post('too fast message');
  assert.equal(first.status, 201);
  assert.equal(second.status, 429);
  await close();
});
