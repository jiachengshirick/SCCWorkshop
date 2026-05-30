import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeTestDb, withServer } from './helpers.js';
import { EventBus } from '../src/realtime.js';
import { createApp } from '../src/app.js';
import { findOrCreateByName } from '../src/auth.js';
import { checkIn } from '../src/checkin-service.js';
import { makeTools } from '../src/mcp/tools.js';

test('checkIn awards 10 once per day and emits checkin:new', () => {
  const db = makeTestDb();
  const bus = new EventBus();
  const events = [];
  bus.on('checkin:new', (e) => events.push(e));
  const { user } = findOrCreateByName(db, 'Pointsy');

  const first = checkIn(db, bus, user.id);
  assert.equal(first.alreadyCheckedIn, false);
  assert.equal(first.awarded, 10);
  assert.equal(first.points, 10);
  assert.equal(events.length, 1);

  const second = checkIn(db, bus, user.id);
  assert.equal(second.alreadyCheckedIn, true);
  assert.equal(second.awarded, 0);
  assert.equal(second.points, 10); // unchanged
  assert.equal(events.length, 1); // no second broadcast
});

test('POST /api/checkin requires auth and is idempotent per day', async () => {
  const db = makeTestDb();
  const { url, close } = await withServer(createApp({ db, bus: new EventBus() }));

  let res = await fetch(`${url}/api/checkin`, { method: 'POST' });
  assert.equal(res.status, 401);

  const { token } = await (await fetch(`${url}/api/auth/join`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Daily' }),
  })).json();

  const r1 = await (await fetch(`${url}/api/checkin`, { method: 'POST', headers: { authorization: `Bearer ${token}` } })).json();
  assert.equal(r1.awarded, 10);
  assert.equal(r1.points, 10);

  const me = await (await fetch(`${url}/api/auth/me`, { headers: { authorization: `Bearer ${token}` } })).json();
  assert.equal(me.checkedInToday, true);
  assert.equal(me.user.points, 10);

  const r2 = await (await fetch(`${url}/api/checkin`, { method: 'POST', headers: { authorization: `Bearer ${token}` } })).json();
  assert.equal(r2.alreadyCheckedIn, true);
  await close();
});

test('MCP check_in awards points and requires sign_in', () => {
  const db = makeTestDb();
  const bus = new EventBus();
  const sessionStore = new Map();
  const tools = makeTools({ db, bus, sessionStore });

  assert.throws(() => tools.check_in({}, 'no-session'), /not signed in/i);

  tools.sign_in({ name: 'MCP User' }, 'sx');
  const r = tools.check_in({}, 'sx');
  assert.equal(r.checked_in, true);
  assert.equal(r.awarded, 10);
  assert.equal(r.points, 10);

  const again = tools.check_in({}, 'sx');
  assert.equal(again.already_checked_in, true);
});
