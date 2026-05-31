import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import { makeTestDb } from './helpers.js';
import { openDb } from '../src/db.js';
import { seed } from '../src/seed.js';
import { getUserByToken } from '../src/auth.js';
import { EventBus, attachWebSocket } from '../src/realtime.js';
import { createApp } from '../src/app.js';
import { readCredsFromHeaders, autoSignIn } from '../src/mcp/server.js';

function parseMcpBody(text) {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('{')) return JSON.parse(trimmed);
  const data = trimmed
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .join('\n');
  return data ? JSON.parse(data) : null;
}

test('readCredsFromHeaders parses username/password, name, or nothing', () => {
  assert.deepEqual(readCredsFromHeaders({ 'x-voc-username': 'scca1', 'x-voc-password': 'pw' }),
    { kind: 'password', username: 'scca1', password: 'pw' });
  assert.deepEqual(readCredsFromHeaders({ 'x-voc-name': 'Li Wei' }), { kind: 'name', name: 'Li Wei' });
  assert.deepEqual(readCredsFromHeaders({ 'x-voc-username': 'solo' }), { kind: 'name', name: 'solo' });
  assert.equal(readCredsFromHeaders({}), null);
});

test('autoSignIn binds the session to the resolved user', () => {
  const db = makeTestDb();
  seed(db, { sccaCount: 2, sccaPassword: 'pw', commentCount: 5 });
  const store = new Map();
  autoSignIn(db, store, 'sid1', { kind: 'password', username: 'scca1', password: 'pw' });
  const s = store.get('sid1');
  assert.ok(s && s.token);
  assert.equal(getUserByToken(db, s.token).username, 'scca1');
});

test('initialize with X-VOC headers pre-authenticates: post_comment works without sign_in', async () => {
  const db = openDb(':memory:');
  seed(db, { sccaCount: 2, sccaPassword: 'pw', commentCount: 5 });
  const bus = new EventBus();
  const sessionStore = new Map();
  const server = http.createServer(createApp({ db, bus, sessionStore }));
  attachWebSocket(server, bus, db);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`);
  const live = new Promise((resolve) => ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString());
    if (m.type === 'comment' && m.data.source === 'mcp') resolve(m.data);
  }));
  await new Promise((r) => ws.on('open', r));

  const acc = 'application/json, text/event-stream';
  async function rpc(body, sid, extraHeaders = {}) {
    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: acc, ...(sid ? { 'mcp-session-id': sid } : {}), ...extraHeaders },
      body: JSON.stringify(body),
    });
    await res.text();
    return res.headers.get('mcp-session-id') || sid;
  }

  // initialize carrying the credentials as headers (what mcp-remote --header sends)
  const sid = await rpc(
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '0' } } },
    null,
    { 'x-voc-username': 'scca1', 'x-voc-password': 'pw' },
  );
  await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, sid);
  // NOTE: no sign_in call — the session was pre-authenticated from headers
  await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'post_comment', arguments: { body: 'posted via header auth' } } }, sid);

  const data = await live;
  assert.equal(data.body, 'posted via header auth');
  assert.equal(data.display_name, 'SCCA 1');

  ws.close();
  await new Promise((r) => server.close(r));
});

test('tool descriptions guide agents to use header-authenticated sessions directly', async () => {
  const db = openDb(':memory:');
  seed(db, { sccaCount: 2, sccaPassword: 'pw', commentCount: 5 });
  const bus = new EventBus();
  const sessionStore = new Map();
  const server = http.createServer(createApp({ db, bus, sessionStore }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const acc = 'application/json, text/event-stream';

  async function rpc(body, sid, extraHeaders = {}) {
    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: acc, ...(sid ? { 'mcp-session-id': sid } : {}), ...extraHeaders },
      body: JSON.stringify(body),
    });
    return {
      sid: res.headers.get('mcp-session-id') || sid,
      body: parseMcpBody(await res.text()),
    };
  }

  try {
    const init = await rpc(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '0' } } },
      null,
      { 'x-voc-username': 'scca1', 'x-voc-password': 'pw' },
    );
    await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, init.sid);
    const list = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, init.sid);

    const byName = Object.fromEntries(list.body.result.tools.map((tool) => [tool.name, tool]));
    assert.match(byName.sign_in.description, /fallback/i);
    assert.match(byName.sign_in.description, /whoami/i);
    assert.match(byName.post_comment.description, /header-authenticated/i);
    assert.doesNotMatch(byName.post_comment.description, /Requires sign_in first/i);
    assert.match(byName.check_in.description, /header-authenticated/i);
    assert.doesNotMatch(byName.check_in.description, /Requires sign_in first/i);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
