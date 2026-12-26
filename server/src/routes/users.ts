import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import type { ReqUser } from '../types';
import { fmtDateTime } from '../utils/datetime';
import { adminDeleteUser, approveUser, rejectUser } from '../services/userService';
import { listReportRecipients } from '../services/reportDeliveryService';

const router = Router();

const idSchema = z.coerce.number().int().positive();

/** 用户列表(含审核状态;用户管理页与 meta 共用) */
router.get('/', (_req, res) => {
  const users = db
    .prepare('SELECT id, username, name, role, status, phone, email, created_at FROM users ORDER BY id')
    .all();
  res.json({ list: users, total: users.length });
});

/** 在职用户通讯录（报告站内投递选择收件人用；所有登录用户可读） */
router.get('/directory', (_req, res) => {
  res.json(listReportRecipients());
});

/** 管理员审核:通过待审的管理员注册(激活并可登录) */
router.post('/:id/approve', (req, res) => {
  approveUser(idSchema.parse(req.params.id), req.user as ReqUser);
  res.json({ message: '已通过，该账号现在可以登录' });
});

/** 管理员审核:拒绝待审注册(删除该待审账号，可重新注册) */
router.post('/:id/reject', (req, res) => {
  rejectUser(idSchema.parse(req.params.id), req.user as ReqUser);
  res.json({ message: '已拒绝并删除该待审账号' });
});

/** 管理员注销他人账号(物理删除;不能注销自己与内置 admin) */
router.delete('/:id', (req, res) => {
  adminDeleteUser(idSchema.parse(req.params.id), req.user as ReqUser);
  res.json({ message: '账号已注销' });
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
