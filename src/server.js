import http from 'node:http';
import { config } from './config.js';
import { openDb } from './db.js';
import { EventBus, attachWebSocket } from './realtime.js';
import { createApp } from './app.js';

const db = openDb(config.dbPath);
const seeded = db.prepare('SELECT COUNT(*) c FROM comments').get().c;
if (!seeded) console.warn('⚠ DB has no comments — run `npm run seed` first.');

const bus = new EventBus();
const sessionStore = new Map();
const app = createApp({ db, bus, sessionStore });
const server = http.createServer(app);
attachWebSocket(server, bus, db);

server.listen(config.port, () => {
  console.log(`VoC BBS on ${config.publicBaseUrl}  (MCP at ${config.publicBaseUrl}/mcp)`);
});
