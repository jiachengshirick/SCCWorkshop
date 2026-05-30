import { Router } from 'express';
import { listCategories } from '../comments-service.js';

export function categoriesRouter(db) {
  const r = Router();
  r.get('/', (_req, res) => res.json({ categories: listCategories(db) }));
  return r;
}
