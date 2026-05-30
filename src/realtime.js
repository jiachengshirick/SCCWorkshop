import { EventEmitter } from 'node:events';
import { WebSocketServer } from 'ws';

export class EventBus extends EventEmitter {}

export function attachWebSocket(httpServer, bus, db) {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  function broadcast(obj) {
    const raw = JSON.stringify(obj);
    for (const client of wss.clients) {
      if (client.readyState === 1) client.send(raw);
    }
  }

  wss.on('connection', (ws) => {
    // send a small backlog so a fresh screen has motion immediately
    if (db) {
      const recent = db.prepare(`
        SELECT c.id, c.body, c.rating, c.sentiment, c.product, c.region, c.created_at,
               u.display_name, u.avatar_color, cat.name AS category, cat.color AS category_color
        FROM comments c
        JOIN users u ON u.id = c.user_id
        JOIN categories cat ON cat.id = c.category_id
        ORDER BY c.id DESC LIMIT 30`).all().reverse();
      ws.send(JSON.stringify({ type: 'backlog', data: recent }));
    }
    ws.send(JSON.stringify({ type: 'live_count', data: wss.clients.size }));
  });

  bus.on('comment:new', (comment) => broadcast({ type: 'comment', data: comment }));
  bus.on('checkin:new', (checkin) => broadcast({ type: 'checkin', data: checkin }));

  // periodic live-count heartbeat for the dashboard
  const interval = setInterval(() => broadcast({ type: 'live_count', data: wss.clients.size }), 5000);
  interval.unref?.();
  wss.on('close', () => clearInterval(interval));

  return wss;
}
