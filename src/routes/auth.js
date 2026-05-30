import { Router } from 'express';
import { findOrCreateByName, signInWithPassword, createUser, createSession, getUserByToken, publicUser } from '../auth.js';
import { hasCheckedInToday } from '../checkin-service.js';

export function authRouter(db) {
  const r = Router();

  r.post('/register', (req, res) => {
    const { name, username, email, password } = req.body || {};
    const display = (name || username || '').trim();
    if (!display) return res.status(400).json({ error: { code: 'BAD_INPUT', message: 'name required' } });
    try {
      const u = createUser(db, {
        username: (username || display).toLowerCase().replace(/\s+/g, '.'),
        display_name: display,
        email,
        password,
      });
      return res.json({ token: createSession(db, u.id), user: publicUser(u) });
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) {
        return res.status(409).json({ error: { code: 'TAKEN', message: 'username taken' } });
      }
      throw e;
    }
  });

  r.post('/join', (req, res) => {
    try {
      const { user, token } = findOrCreateByName(db, (req.body || {}).name);
      res.json({ token, user: publicUser(user) });
    } catch (e) {
      res.status(400).json({ error: { code: e.code || 'BAD_INPUT', message: e.message } });
    }
  });

  r.post('/login', (req, res) => {
    const { username, password } = req.body || {};
    try {
      const { user, token } = signInWithPassword(db, username, password);
      res.json({ token, user: publicUser(user) });
    } catch (e) {
      res.status(401).json({ error: { code: 'INVALID_CREDS', message: e.message } });
    }
  });

  r.get('/me', (req, res) => {
    const u = getUserByToken(db, (req.headers.authorization || '').replace(/^Bearer /, ''));
    if (!u) return res.status(401).json({ error: { code: 'NO_AUTH', message: 'not signed in' } });
    res.json({ user: publicUser(u), checkedInToday: hasCheckedInToday(db, u.id) });
  });

  return r;
}
