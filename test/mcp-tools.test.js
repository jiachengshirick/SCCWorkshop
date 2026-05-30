import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeTestDb } from './helpers.js';
import { EventBus } from '../src/realtime.js';
import { seed } from '../src/seed.js';
import { makeTools } from '../src/mcp/tools.js';

function setup() {
  const db = makeTestDb();
  seed(db, { sccaCount: 2, sccaPassword: 'pw', commentCount: 10 });
  const bus = new EventBus();
  const sessionStore = new Map();
  return { tools: makeTools({ db, bus, sessionStore }), db, bus, sessionStore };
}

test('name-only sign_in then post_comment (Chinese, no category) lands in General', () => {
  const { tools, bus } = setup();
  const events = [];
  bus.on('comment:new', (c) => events.push(c));
  const sid = 'sess-1';
  const s = tools.sign_in({ name: 'Li Wei' }, sid);
  assert.equal(s.signed_in_as.display_name, 'Li Wei');
  const p = tools.post_comment({ body: '大家好' }, sid);
  assert.equal(p.posted.body, '大家好');
  assert.equal(p.posted.category, 'General');
  assert.equal(events.length, 1);
});

test('whoami reflects session identity', () => {
  const { tools } = setup();
  assert.equal(tools.whoami({}, 'no-session').signed_in_as, null);
  tools.sign_in({ name: 'Mei' }, 'sess-2');
  assert.equal(tools.whoami({}, 'sess-2').signed_in_as.display_name, 'Mei');
});

test('post_comment without sign_in throws NO_AUTH', () => {
  const { tools } = setup();
  assert.throws(() => tools.post_comment({ body: 'hi' }, 'sess-x'), /not signed in/i);
});

test('unknown category throws', () => {
  const { tools } = setup();
  tools.sign_in({ name: 'X' }, 's3');
  assert.throws(() => tools.post_comment({ body: 'hi', category: 'nope' }, 's3'), /unknown category/i);
});

test('sign_in with password validates against pre-seeded scca account', () => {
  const { tools } = setup();
  const ok = tools.sign_in({ name: 'scca1', password: 'pw' }, 's4');
  assert.equal(ok.signed_in_as.role, 'cio');
  assert.throws(() => tools.sign_in({ name: 'scca1', password: 'bad' }, 's5'), /invalid/i);
});

test('sign_in with a new username+password creates a credentialed account, then re-verifies', () => {
  const { tools } = setup();
  const s1 = tools.sign_in({ username: 'alice.demo', password: 'pw123' }, 'b1');
  assert.equal(s1.signed_in_as.username, 'alice.demo');
  // same credentials on a new session resolve to the same account
  const s2 = tools.sign_in({ username: 'alice.demo', password: 'pw123' }, 'b2');
  assert.equal(s2.signed_in_as.id, s1.signed_in_as.id);
  // wrong password is rejected (verified, not auto-created)
  assert.throws(() => tools.sign_in({ username: 'alice.demo', password: 'WRONG' }, 'b3'), /invalid/i);
});
