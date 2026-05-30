export const CHECKIN_POINTS = 10;

function today() {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
}

export function hasCheckedInToday(db, userId) {
  const u = db.prepare('SELECT last_checkin_date FROM users WHERE id = ?').get(userId);
  return !!u && u.last_checkin_date === today();
}

// Daily check-in: awards CHECKIN_POINTS once per day. On success emits
// 'checkin:new' on the bus so every connected board shows the animation.
// Returns { alreadyCheckedIn, awarded, points, display_name, avatar_color }.
export function checkIn(db, bus, userId) {
  const u = db.prepare('SELECT id, display_name, avatar_color, points, last_checkin_date FROM users WHERE id = ?').get(userId);
  if (!u) { const e = new Error('user not found'); e.code = 'NOT_FOUND'; throw e; }

  if (u.last_checkin_date === today()) {
    return { alreadyCheckedIn: true, awarded: 0, points: u.points, display_name: u.display_name, avatar_color: u.avatar_color };
  }

  const points = u.points + CHECKIN_POINTS;
  db.prepare('UPDATE users SET points = ?, last_checkin_date = ? WHERE id = ?').run(points, today(), userId);
  const result = { alreadyCheckedIn: false, awarded: CHECKIN_POINTS, points, display_name: u.display_name, avatar_color: u.avatar_color };
  if (bus) bus.emit('checkin:new', result);
  return result;
}
