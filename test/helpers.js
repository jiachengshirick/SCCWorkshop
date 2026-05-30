import http from 'node:http';
import { openDb } from '../src/db.js';

// Fresh in-memory DB with schema applied.
export function makeTestDb() {
  return openDb(':memory:');
}

// Start an express app on an ephemeral port; return base url + close().
export function withServer(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}`,
        server,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}
