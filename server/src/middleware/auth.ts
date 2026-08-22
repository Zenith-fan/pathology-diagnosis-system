import type { NextFunction, Request, Response } from 'express';
import { db } from '../db';
import { verifyToken } from '../utils/token';
import type { ReqUser } from '../types';

// 白名单：登录、注册、验证码、找回密码、meta（GET，登录页也需要枚举）
const WHITELIST = new Set([
  'POST /auth/login',
  'POST /auth/login-by-code',
  'POST /auth/code/send',
  'POST /auth/forgot/reset',
  'POST /auth/register',
  'GET /meta',
]);

export function authGuard(req: Request, res: Response, next: NextFunction): void {
  const key = `${req.method} ${req.path}`;
  if (WHITELIST.has(key)) {
    next();
    return;
  }
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const userId = token ? verifyToken(token) : null;
  if (userId == null) {
    res.status(401).json({ message: '未登录或会话已过期' });
    return;
  }
  const user = db
    .prepare('SELECT id, username, name, role FROM users WHERE id = ?')
    .get(userId) as ReqUser | undefined;
  if (!user) {
    res.status(401).json({ message: '账号不存在' });
    return;
  }
  req.user = user;
  next();
}
