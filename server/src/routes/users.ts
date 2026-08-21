import { Router } from 'express';
import { db } from '../db';

const router = Router();

router.get('/', (_req, res) => {
  const users = db.prepare('SELECT id, username, name, role FROM users ORDER BY id').all();
  res.json({ list: users, total: users.length });
});

export default router;
