import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { authRouter } from './routes/auth.js';
import { categoriesRouter } from './routes/categories.js';
import { commentsRouter } from './routes/comments.js';
import { statsRouter } from './routes/stats.js';
import { checkinRouter } from './routes/checkin.js';
import { mountMcp } from './mcp/server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp({ db, bus, sessionStore = new Map() }) {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRouter(db));
  app.use('/api/categories', categoriesRouter(db));
  app.use('/api/comments', commentsRouter(db, bus));
  app.use('/api/stats', statsRouter(db));
  app.use('/api/checkin', checkinRouter(db, bus));

  mountMcp(app, { db, bus, sessionStore }); // adds /mcp (Task 8)

  app.use(express.static(path.join(__dirname, '..', 'public')));

  // central error handler
  app.use((err, _req, res, _next) => {
    console.error(err);
    res.status(500).json({ error: { code: 'INTERNAL', message: 'server error' } });
  });

  return app;
}
