import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { sha256 } from '../utils/password';
import { signToken } from '../utils/token';

const router = Router();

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

router.get('/me', (req, res) => {
  res.json({ user: req.user ?? null });
});

export default router;
