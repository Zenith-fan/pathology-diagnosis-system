import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { sha256 } from '../utils/password';
import { signToken } from '../utils/token';
import { fmtDateTime } from '../utils/datetime';
import { changePasswordSchema, registerSchema, updateMeSchema } from '../utils/validate';
import type { ReqUser } from '../types';

const router = Router();

interface MeRow {
  id: number;
  username: string;
  name: string;
  role: string;
  gender: string | null;
  bio: string;
  avatar: string | null;
  created_at: string;
}

const loginSchema = z.object({
  username: z.string().min(1, '请填写用户名'),
  password: z.string().min(1, '请填写密码'),
});

router.post('/login', (req, res) => {
  const body = loginSchema.parse(req.body);
  const user = db
    .prepare('SELECT * FROM users WHERE username = ? AND password = ?')
    .get(body.username, sha256(body.password)) as
    | { id: number; username: string; password: string; name: string; role: string }
    | undefined;
  if (!user) {
    res.status(401).json({ message: '用户名或密码错误' });
    return;
  }
  res.json({
    token: signToken(user.id),
    user: { id: user.id, username: user.username, name: user.name, role: user.role },
  });
});

router.post('/register', (req, res) => {
  const body = registerSchema.parse(req.body);
  const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(body.username);
  if (exists) {
    res.status(409).json({ message: '用户名已存在' });
    return;
  }
  const info = db
    .prepare('INSERT INTO users (username, password, name, role, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(body.username, sha256(body.password), body.name, body.role, fmtDateTime());
  const id = Number(info.lastInsertRowid);
  // 与登录响应同构：注册即登录
  res.status(201).json({
    token: signToken(id),
    user: { id, username: body.username, name: body.name, role: body.role },
  });
});

router.get('/me', (req, res) => {
  const user = db
    .prepare('SELECT id, username, name, role, gender, bio, avatar, created_at FROM users WHERE id = ?')
    .get((req.user as ReqUser | undefined)?.id ?? -1) as MeRow | undefined;
  res.json({ user: user ?? null });
});

/** 修改个人资料：姓名必填；gender/bio/avatar 仅更新传入字段（传 null 表示清空） */
router.put('/me', (req, res) => {
  const body = updateMeSchema.parse(req.body);
  const user = req.user as ReqUser;
  const sets = ['name = ?'];
  const args: unknown[] = [body.name];
  if (body.gender !== undefined) {
    sets.push('gender = ?');
    args.push(body.gender);
  }
  if (body.bio !== undefined) {
    sets.push('bio = ?');
    args.push(body.bio);
  }
  if (body.avatar !== undefined) {
    sets.push('avatar = ?');
    args.push(body.avatar);
  }
  db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...args, user.id);
  const updated = db
    .prepare('SELECT id, username, name, role, gender, bio, avatar, created_at FROM users WHERE id = ?')
    .get(user.id) as MeRow;
  res.json({ user: updated });
});

/** 修改密码：校验原密码；token 为 userId 级签名，改密后当前会话仍有效 */
router.put('/password', (req, res) => {
  const body = changePasswordSchema.parse(req.body);
  const user = req.user as ReqUser;
  const row = db.prepare('SELECT password FROM users WHERE id = ?').get(user.id) as
    | { password: string }
    | undefined;
  if (!row || row.password !== sha256(body.oldPassword)) {
    res.status(400).json({ message: '原密码错误' });
    return;
  }
  db.prepare('UPDATE users SET password = ? WHERE id = ?').run(sha256(body.newPassword), user.id);
  res.json({ message: '密码已更新' });
});

export default router;
