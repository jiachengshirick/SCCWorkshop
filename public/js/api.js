const TOKEN_KEY = 'voc_token';
const USER_KEY = 'voc_user';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t) => localStorage.setItem(TOKEN_KEY, t);
export const clearToken = () => { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); };
export const getStoredUser = () => { try { return JSON.parse(localStorage.getItem(USER_KEY)); } catch { return null; } };
export const setStoredUser = (u) => localStorage.setItem(USER_KEY, JSON.stringify(u));

async function req(path, opts = {}) {
  const headers = { 'content-type': 'application/json', ...(opts.headers || {}) };
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(path, { ...opts, headers });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error?.message || res.statusText);
  return json;
}

export const api = {
  join: (name) => req('/api/auth/join', { method: 'POST', body: JSON.stringify({ name }) }),
  register: (payload) => req('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  login: (username, password) => req('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  me: () => req('/api/auth/me'),
  checkin: () => req('/api/checkin', { method: 'POST' }),
  categories: () => req('/api/categories'),
  comments: (q = '') => req(`/api/comments${q}`),
  post: (payload) => req('/api/comments', { method: 'POST', body: JSON.stringify(payload) }),
  stats: () => req('/api/stats'),
};
