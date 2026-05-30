import { findOrCreateByName, signInOrRegister, getUserByToken, publicUser } from '../auth.js';
import { createComment, listComments, listCategories, getStats } from '../comments-service.js';
import { checkIn } from '../checkin-service.js';

// sessionStore: Map<sessionId, { userId, token }>
function currentUser(db, sessionStore, sessionId, explicitToken) {
  if (explicitToken) {
    const u = getUserByToken(db, explicitToken);
    if (u) return u;
  }
  const s = sessionStore.get(sessionId);
  if (s) return getUserByToken(db, s.token);
  return null;
}

export function makeTools({ db, bus, sessionStore }) {
  return {
    sign_in({ name, username, password }, sessionId) {
      const id = String(username || name || '').trim();
      const result = password
        ? signInOrRegister(db, { username: id, password, display_name: name || username })
        : findOrCreateByName(db, id);
      sessionStore.set(sessionId, { userId: result.user.id, token: result.token });
      return { signed_in_as: publicUser(result.user), token: result.token };
    },

    whoami(_args, sessionId) {
      const u = currentUser(db, sessionStore, sessionId);
      return u ? { signed_in_as: publicUser(u) } : { signed_in_as: null, hint: 'call sign_in first' };
    },

    list_categories() {
      return { categories: listCategories(db).map((c) => ({ key: c.key, name: c.name, count: c.count })) };
    },

    post_comment(args, sessionId) {
      const u = currentUser(db, sessionStore, sessionId, args.token);
      if (!u) { const e = new Error('not signed in — call sign_in first'); e.code = 'NO_AUTH'; throw e; }
      const c = createComment(db, bus, {
        userId: u.id,
        category: args.category,
        body: args.body,
        rating: args.rating,
        product: args.product,
        region: args.region,
        tags: args.tags,
        source: 'mcp',
      });
      return { posted: { id: c.id, body: c.body, category: c.category, author: c.display_name, created_at: c.created_at } };
    },

    check_in(args, sessionId) {
      const u = currentUser(db, sessionStore, sessionId, args?.token);
      if (!u) { const e = new Error('not signed in — call sign_in first'); e.code = 'NO_AUTH'; throw e; }
      const r = checkIn(db, bus, u.id);
      return r.alreadyCheckedIn
        ? { already_checked_in: true, points: r.points, message: 'You already checked in today.' }
        : { checked_in: true, awarded: r.awarded, points: r.points, message: `Check-in successful! +${r.awarded} forum points.` };
    },

    list_recent_comments({ category, limit = 10 } = {}) {
      return { comments: listComments(db, { categoryKey: category, limit: Math.min(Number(limit) || 10, 50) }) };
    },

    get_stats() {
      return getStats(db);
    },
  };
}
