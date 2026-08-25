import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { fmtDateTime } from '../utils/datetime';
import type { ReqUser } from '../types';

/** 站内消息中心:流转到新状态时通知对应角色,顶栏铃铛轮询拉取 */
const router = Router();

router.get('/', (req, res) => {
  const user = req.user as ReqUser;
  const list = db
    .prepare('SELECT * FROM messages WHERE user_id = ? ORDER BY id DESC LIMIT 50')
    .all(user.id);
  const unread = (
    db.prepare('SELECT COUNT(*) AS n FROM messages WHERE user_id = ? AND is_read = 0').get(user.id) as { n: number }
  ).n;
  res.json({ list, unread });
});

router.put('/read-all', (req, res) => {
  const user = req.user as ReqUser;
  db.prepare('UPDATE messages SET is_read = 1 WHERE user_id = ?').run(user.id);
  res.json({ message: '已全部标记为已读' });
});

router.put('/:id/read', (req, res) => {
  const user = req.user as ReqUser;
  const id = z.coerce.number().int().positive().parse(req.params.id);
  db.prepare('UPDATE messages SET is_read = 1 WHERE id = ? AND user_id = ?').run(id, user.id);
  res.json({ message: '已读' });
});

export default router;
