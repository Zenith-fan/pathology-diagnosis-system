import { Router } from 'express';
import { db } from '../db';
import type { ReqUser } from '../types';
import { fmtDateTime } from '../utils/datetime';

const router = Router();

router.get('/', (_req, res) => {
  const users = db.prepare('SELECT id, username, name, role FROM users ORDER BY id').all();
  res.json({ list: users, total: users.length });
});

/** 个人中心：当前用户最近操作 + 统计 */
router.get('/me/activities', (req, res) => {
  const user = req.user as ReqUser;
  const list = db
    .prepare(
      `SELECT e.*, c.pathology_no, c.status AS case_status
       FROM case_events e JOIN cases c ON c.id = e.case_id
       WHERE e.operator_id = ?
       ORDER BY e.created_at DESC, e.id DESC
       LIMIT 50`,
    )
    .all(user.id);
  const count = (sql: string, ...args: unknown[]): number =>
    (db.prepare(sql).get(...args) as { n: number }).n;
  const total = count('SELECT COUNT(*) AS n FROM case_events WHERE operator_id = ?', user.id);
  const thisMonth = count(
    'SELECT COUNT(*) AS n FROM case_events WHERE operator_id = ? AND created_at LIKE ?',
    user.id,
    `${fmtDateTime().slice(0, 7)}%`,
  );
  res.json({ list, stats: { total, thisMonth } });
});

export default router;
