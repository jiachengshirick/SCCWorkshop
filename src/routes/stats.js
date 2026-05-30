import { Router } from 'express';
import { getStats } from '../comments-service.js';

export function statsRouter(db) {
  const r = Router();
  r.get('/', (_req, res) => res.json(getStats(db)));
  return r;
}
