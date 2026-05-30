import { Router } from 'express';
import { getUserByToken } from '../auth.js';
import { createComment, listComments } from '../comments-service.js';

export function commentsRouter(db, bus) {
  const r = Router();

  r.get('/', (req, res) => {
    const { category, limit, offset, sort } = req.query;
    res.json({ comments: listComments(db, { categoryKey: category, limit, offset, sort }) });
  });

  r.post('/', (req, res) => {
    const u = getUserByToken(db, (req.headers.authorization || '').replace(/^Bearer /, ''));
    if (!u) return res.status(401).json({ error: { code: 'NO_AUTH', message: 'sign in first' } });
    try {
      const c = createComment(db, bus, { userId: u.id, ...req.body, source: 'web' });
      res.status(201).json(c);
    } catch (e) {
      const status = e.code === 'TOO_LONG' ? 413 : e.code === 'NO_CATEGORY' ? 404 : e.code === 'RATE_LIMIT' ? 429 : 400;
      res.status(status).json({ error: { code: e.code || 'BAD_INPUT', message: e.message } });
    }
  });

  r.post('/:id/like', (req, res) => {
    db.prepare('UPDATE comments SET likes = likes + 1 WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  return r;
}
