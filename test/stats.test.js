import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeTestDb, withServer } from './helpers.js';
import { createApp } from '../src/app.js';
import { EventBus } from '../src/realtime.js';
import { seed } from '../src/seed.js';

test('GET /api/stats returns aggregates matching seed', async () => {
  const db = makeTestDb();
  seed(db, { sccaCount: 2, sccaPassword: 'pw', commentCount: 50 });
  const { url, close } = await withServer(createApp({ db, bus: new EventBus() }));
  const stats = await (await fetch(`${url}/api/stats`)).json();
  assert.equal(stats.total, 50);
  assert.equal(stats.byCategory.length, 9);
  assert.ok(typeof stats.avgRating === 'number');
  assert.ok(Array.isArray(stats.sentiment));
  await close();
});

test('GET /api/categories lists 9 categories with counts', async () => {
  const db = makeTestDb();
  seed(db, { sccaCount: 2, sccaPassword: 'pw', commentCount: 30 });
  const { url, close } = await withServer(createApp({ db, bus: new EventBus() }));
  const { categories } = await (await fetch(`${url}/api/categories`)).json();
  assert.equal(categories.length, 9);
  assert.ok(categories.every((c) => typeof c.count === 'number'));
  assert.ok(categories.some((c) => c.key === 'general'));
  await close();
});
