import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

const PALETTE = ['#E61A27', '#111827', '#F59E0B', '#10B981', '#3B82F6', '#8B5CF6', '#EC4899', '#14B8A6'];

function slugifyUsername(name) {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '');
  return base || 'user';
}

function colorFor(name) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

function newToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function createSession(db, userId) {
  const token = newToken();
  db.prepare('INSERT INTO sessions (user_id, token, created_at) VALUES (?,?,?)')
    .run(userId, token, new Date().toISOString());
  return token;
}

export function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    display_name: u.display_name,
    role: u.role,
    avatar_color: u.avatar_color,
    points: u.points ?? 0,
  };
}

export function createUser(db, { username, display_name, email = null, role = 'customer', password = null, avatar_color }) {
  const hash = password ? bcrypt.hashSync(password, 10) : null;
  const color = avatar_color || colorFor(display_name || username);
  const info = db.prepare(
    'INSERT INTO users (username, display_name, email, role, avatar_color, password_hash, created_at) VALUES (?,?,?,?,?,?,?)'
  ).run(username, display_name, email, role, color, hash, new Date().toISOString());
  return db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
}

// Passwordless find-or-create by display name (demo sign-in). Returns {user, token}.
export function findOrCreateByName(db, name) {
  const display = String(name || '').trim();
  if (!display) {
    const e = new Error('name is required');
    e.code = 'BAD_INPUT';
    throw e;
  }
  let user = db.prepare('SELECT * FROM users WHERE display_name = ? COLLATE NOCASE').get(display);
  if (!user) {
    let username = slugifyUsername(display);
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) {
      username = `${username}.${crypto.randomBytes(2).toString('hex')}`;
    }
    user = createUser(db, { username, display_name: display, role: 'customer' });
  }
  return { user, token: createSession(db, user.id) };
}

export function signInWithPassword(db, username, password) {
  const user = db.prepare('SELECT * FROM users WHERE username = ? OR display_name = ? COLLATE NOCASE').get(username, username);
  if (!user || !user.password_hash || !bcrypt.compareSync(password, user.password_hash)) {
    const e = new Error('invalid username or password');
    e.code = 'INVALID_CREDS';
    throw e;
  }
  return { user, token: createSession(db, user.id) };
}

// Username + password sign-in for MCP agents: verifies an existing account, or
// creates it on first use if the username is new. (The web /login stays strict —
// see signInWithPassword. This is the convenient agent path.)
export function signInOrRegister(db, { username, password, display_name }) {
  const id = String(username || '').trim();
  if (!id) { const e = new Error('username is required'); e.code = 'BAD_INPUT'; throw e; }
  if (!password) { const e = new Error('password is required'); e.code = 'BAD_INPUT'; throw e; }
  let user = db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE OR display_name = ? COLLATE NOCASE').get(id, id);
  if (user) {
    if (user.password_hash) {
      if (!bcrypt.compareSync(password, user.password_hash)) {
        const e = new Error('invalid username or password'); e.code = 'INVALID_CREDS'; throw e;
      }
    } else {
      // a name-created (passwordless) account claims a password on first credentialed sign-in
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(password, 10), user.id);
    }
  } else {
    let uname = slugifyUsername(id);
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(uname)) {
      uname = `${uname}.${crypto.randomBytes(2).toString('hex')}`;
    }
    user = createUser(db, { username: uname, display_name: display_name || id, role: 'customer', password });
  }
  return { user, token: createSession(db, user.id) };
}

export function getUserByToken(db, token) {
  if (!token) return null;
  const row = db.prepare(
    'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?'
  ).get(token);
  return row || null;
}
