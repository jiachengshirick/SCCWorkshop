import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import { EventBus, attachWebSocket } from '../src/realtime.js';
import { makeTestDb } from './helpers.js';

test('EventBus forwards comment:new to WS clients', async () => {
  const db = makeTestDb();
  const bus = new EventBus();
  const server = http.createServer();
  attachWebSocket(server, bus, db);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();

  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const got = new Promise((resolve) => {
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'comment') resolve(msg.data);
    });
  });
  await new Promise((r) => ws.on('open', r));
  bus.emit('comment:new', { id: 1, body: 'hi', display_name: 'X' });
  const data = await got;
  assert.equal(data.body, 'hi');
  ws.close();
  await new Promise((r) => server.close(r));
});
