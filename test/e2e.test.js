import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import { openDb } from '../src/db.js';
import { seed } from '../src/seed.js';
import { EventBus, attachWebSocket } from '../src/realtime.js';
import { createApp } from '../src/app.js';

test('MCP post broadcasts to a websocket client (end to end)', async () => {
  const db = openDb(':memory:');
  seed(db, { sccaCount: 2, sccaPassword: 'pw', commentCount: 10 });
  const bus = new EventBus();
  const sessionStore = new Map();
  const server = http.createServer(createApp({ db, bus, sessionStore }));
  attachWebSocket(server, bus, db);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  // WS client waits for the live MCP-sourced comment
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`);
  const live = new Promise((resolve) => {
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.type === 'comment' && m.data.source === 'mcp') resolve(m.data);
    });
  });
  await new Promise((r) => ws.on('open', r));

  const acc = 'application/json, text/event-stream';
  async function rpc(body, sid) {
    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: acc, ...(sid ? { 'mcp-session-id': sid } : {}) },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    return { sid: res.headers.get('mcp-session-id') || sid, text, status: res.status };
  }

  // initialize -> capture session id
  const init = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '0' } } });
  assert.equal(init.status, 200);
  const sid = init.sid;
  assert.ok(sid, 'server returns a session id');

  await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, sid);
  // sign in by name, then post (no category -> General; Chinese body)
  await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'sign_in', arguments: { name: 'Li Wei' } } }, sid);
  await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'post_comment', arguments: { body: '大家好' } } }, sid);

  const data = await live;
  assert.equal(data.body, '大家好');
  assert.equal(data.display_name, 'Li Wei');
  assert.equal(data.category, 'General');

  ws.close();
  await new Promise((r) => server.close(r));
});
