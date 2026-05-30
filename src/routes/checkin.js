import { Router } from 'express';
import { getUserByToken } from '../auth.js';
import { checkIn } from '../checkin-service.js';

export function checkinRouter(db, bus) {
  const r = Router();
  r.post('/', (req, res) => {
    const u = getUserByToken(db, (req.headers.authorization || '').replace(/^Bearer /, ''));
    if (!u) return res.status(401).json({ error: { code: 'NO_AUTH', message: 'sign in first' } });
    res.json(checkIn(db, bus, u.id));
  });
  return r;
}
