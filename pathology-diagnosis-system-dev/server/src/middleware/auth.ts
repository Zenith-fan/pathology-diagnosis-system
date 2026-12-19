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
  // EventSource(SSE)无法自定义请求头,允许 ?token= 查询参数传递(仅此一处兼容)
  const token = header.startsWith('Bearer ') ? header.slice(7) : (req.query.token as string) ?? '';
  const payload = token ? verifyToken(token) : null;
  if (payload == null) {
    res.status(401).json({ message: '未登录或会话已过期' });
    return;
  }
  const user = db
    .prepare('SELECT id, username, name, role, token_version FROM users WHERE id = ?')
    .get(payload.userId) as (ReqUser & { token_version: number }) | undefined;
  if (!user) {
    res.status(401).json({ message: '账号不存在' });
    return;
  }
  if (user.token_version !== payload.tokenVersion) {
    res.status(401).json({ message: '凭证已失效（密码已变更或账号已注销），请重新登录' });
    return;
  }
  req.user = user;
  next();
}
