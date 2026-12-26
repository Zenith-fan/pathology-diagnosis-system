import { Router } from 'express';
import { db } from '../db';
import { hashPassword, verifyPassword } from '../utils/password';
import { signToken } from '../utils/token';
import { CodeError, sendCode, verifyCode } from '../utils/verifyCode';
import { RateLimitError, checkLoginAllowed, getRemainingAttempts, recordFailure, recordSuccess } from '../utils/loginLimiter';
import { AppError } from '../middleware/error';
import { registerUser } from '../services/userService';
import { notifyActiveAdmins } from '../utils/notify';
import {
  changePasswordSchema,
  deleteMeSchema,
  forgotResetSchema,
  loginByCodeSchema,
  loginSchema,
  registerSchema,
  sendCodeSchema,
  updateMeSchema,
} from '../utils/validate';
import type { ReqUser } from '../types';

const router = Router();

interface UserFull {
  id: number;
  username: string;
  password: string;
  name: string;
  role: string;
  token_version: number;
  must_change_pw: number;
  status: string;
  gender: string | null;
  bio: string;
  avatar: string | null;
  phone: string | null;
  email: string | null;
  created_at: string;
}

interface MeRow {
  id: number;
  username: string;
  name: string;
  role: string;
  gender: string | null;
  bio: string;
  avatar: string | null;
  phone: string | null;
  email: string | null;
  created_at: string;
}

const safeUser = (u: UserFull) => ({ id: u.id, username: u.username, name: u.name, role: u.role, mustChangePw: u.must_change_pw === 1 });
const findUserByAccount = (account: string): UserFull | undefined =>
  db.prepare('SELECT * FROM users WHERE username = ? OR phone = ? OR email = ?').get(account, account, account) as
    | UserFull
    | undefined;

/** 账密登录：账号 = 工号 / 手机号 / 邮箱；限流防暴力破解；旧 SHA-256 散列透明升级为 bcrypt */
router.post('/login', (req, res) => {
  const body = loginSchema.parse(req.body);
  const ip = req.ip ?? 'unknown';
  try {
    checkLoginAllowed(body.account, ip);
  } catch (e) {
    if (e instanceof RateLimitError) {
      res.status(429).json({ message: e.message });
      return;
    }
    throw e;
  }
  const user = findUserByAccount(body.account);
  const verified = user ? verifyPassword(body.password, user.password) : null;
  if (!user || verified === null) {
    // 先取剩余次数再记录本次失败,提示用户还剩几次机会,避免「突然被锁」
    const left = getRemainingAttempts(body.account, ip) - 1;
    recordFailure(body.account, ip);
    res.status(401).json({
      message: left > 0 ? `账号或密码错误，还可尝试 ${left} 次，失败次数用尽将锁定 15 分钟` : '账号或密码错误，失败次数已达上限，该账号已锁定 15 分钟',
    });
    return;
  }
  // 管理员注册后等待审核的账号不可登录(不计入失败次数)
  if (user.status === 'pending') {
    res.status(403).json({ message: '账号正在等待管理员审核，审核通过后方可登录' });
    return;
  }
  recordSuccess(body.account, ip);
  // 旧散列透明升级入库
  if (verified !== user.password) {
    db.prepare('UPDATE users SET password = ? WHERE id = ?').run(verified, user.id);
  }
  res.json({ token: signToken(user.id, user.token_version), user: safeUser(user) });
});

router.post('/register', (req, res) => {
  const body = registerSchema.parse(req.body);
  // 普通角色注册即生效;注册管理员进入待审核状态,由现有管理员审核
  const pending = body.role === '管理员';
  const { id } = registerUser(
    { username: body.username, password: body.password, name: body.name, role: body.role, phone: body.phone, email: body.email },
    pending,
  );
  if (pending) {
    notifyActiveAdmins(
      '新的管理员注册待审核',
      `${body.name}(${body.username}) 注册了管理员账号，请前往「用户管理」审核。`,
    );
    res.status(201).json({ message: '注册成功，请等待现有管理员审核，审核通过后即可登录' });
    return;
  }
  // 与登录响应同构：注册即登录
  res.status(201).json({
    token: signToken(id, 0),
    user: { id, username: body.username, name: body.name, role: body.role, mustChangePw: false },
  });
});

/** 发送验证码（演示模式：明文码随响应返回，由前端展示） */
router.post('/code/send', (req, res) => {
  const body = sendCodeSchema.parse(req.body);
  const user = findUserByAccount(body.account);
  if (!user) {
    res.status(404).json({ message: '该手机号/邮箱未绑定任何账号' });
    return;
  }
  try {
    const demoCode = sendCode(body.account, body.scene);
    res.json({ demoCode, message: '验证码已发送（演示模式）' });
  } catch (e) {
    if (e instanceof CodeError) {
      res.status(429).json({ message: e.message });
      return;
    }
    throw e;
  }
});

/** 验证码登录 */
router.post('/login-by-code', (req, res) => {
  const body = loginByCodeSchema.parse(req.body);
  const user = findUserByAccount(body.account);
  if (!user) {
    res.status(404).json({ message: '该手机号/邮箱未绑定任何账号' });
    return;
  }
  if (user.status === 'pending') {
    res.status(403).json({ message: '账号正在等待管理员审核，审核通过后方可登录' });
    return;
  }
  try {
    verifyCode(body.account, 'login', body.code);
  } catch (e) {
    if (e instanceof CodeError) {
      res.status(400).json({ message: e.message });
      return;
    }
    throw e;
  }
  res.json({ token: signToken(user.id, user.token_version), user: safeUser(user) });
});

/** 找回密码：验证码校验通过后重置 */
router.post('/forgot/reset', (req, res) => {
  const body = forgotResetSchema.parse(req.body);
  const user = findUserByAccount(body.account);
  if (!user) {
    res.status(404).json({ message: '该手机号/邮箱未绑定任何账号' });
    return;
  }
  try {
    verifyCode(body.account, 'reset', body.code);
  } catch (e) {
    if (e instanceof CodeError) {
      res.status(400).json({ message: e.message });
      return;
    }
    throw e;
  }
  db.prepare('UPDATE users SET password = ?, token_version = token_version + 1 WHERE id = ?').run(hashPassword(body.newPassword), user.id);
  res.json({ message: '密码已重置，请使用新密码登录' });
});

router.get('/me', (req, res) => {
  const user = db
    .prepare(
      'SELECT id, username, name, role, gender, bio, avatar, phone, email, created_at FROM users WHERE id = ?',
    )
    .get((req.user as ReqUser | undefined)?.id ?? -1) as MeRow | undefined;
  res.json({ user: user ?? null });
});

/** 修改个人资料：姓名必填；gender/bio/avatar/phone/email 仅更新传入字段（传 null 表示清空） */
router.put('/me', (req, res) => {
  const body = updateMeSchema.parse(req.body);
  const user = req.user as ReqUser;
  if (body.phone) {
    const taken = db.prepare('SELECT id FROM users WHERE phone = ? AND id != ?').get(body.phone, user.id);
    if (taken) throw new AppError(409, '该手机号已被其他账号绑定');
  }
  if (body.email) {
    const taken = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(body.email, user.id);
    if (taken) throw new AppError(409, '该邮箱已被其他账号绑定');
  }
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
  if (body.phone !== undefined) {
    sets.push('phone = ?');
    args.push(body.phone);
  }
  if (body.email !== undefined) {
    sets.push('email = ?');
    args.push(body.email);
  }
  db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...args, user.id);
  const updated = db
    .prepare(
      'SELECT id, username, name, role, gender, bio, avatar, phone, email, created_at FROM users WHERE id = ?',
    )
    .get(user.id) as MeRow;
  res.json({ user: updated });
});

/** 修改密码：校验原密码；递增 token_version 吊销其他设备的旧 token，并返回新 token 让当前设备免于重新登录 */
router.put('/password', (req, res) => {
  const body = changePasswordSchema.parse(req.body);
  const user = req.user as ReqUser;
  const row = db.prepare('SELECT password FROM users WHERE id = ?').get(user.id) as
    | { password: string }
    | undefined;
  if (!row || verifyPassword(body.oldPassword, row.password) === null) {
    res.status(400).json({ message: '原密码错误' });
    return;
  }
  const tokenVersion = (db.prepare('SELECT token_version FROM users WHERE id = ?').get(user.id) as { token_version: number }).token_version + 1;
  db.prepare('UPDATE users SET password = ?, token_version = ?, must_change_pw = 0 WHERE id = ?')
    .run(hashPassword(body.newPassword), tokenVersion, user.id);
  res.json({ message: '密码已更新', token: signToken(user.id, tokenVersion) });
});

/**
 * 注销账号：需验证当前密码；内置管理员不可注销。
 * 删除用户行（历史病例/流转记录中的操作人姓名为快照冗余，注销后仍正常显示）。
 */
router.delete('/me', (req, res) => {
  const body = deleteMeSchema.parse(req.body);
  const user = req.user as ReqUser;
  if (user.username === 'admin') {
    throw new AppError(403, '内置管理员账号不可注销');
  }
  const row = db.prepare('SELECT password FROM users WHERE id = ?').get(user.id) as
    | { password: string }
    | undefined;
  if (!row || verifyPassword(body.password, row.password) === null) {
    res.status(400).json({ message: '密码错误' });
    return;
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
  // 一并清理该用户的 AI 会话
  db.prepare('DELETE FROM ai_messages WHERE conversation_id IN (SELECT id FROM ai_conversations WHERE user_id = ?)').run(user.id);
  db.prepare('DELETE FROM ai_conversations WHERE user_id = ?').run(user.id);
  res.json({ message: '账号已注销' });
});

export default router;
