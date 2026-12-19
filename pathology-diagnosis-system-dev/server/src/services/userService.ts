import { db } from '../db';
import { AppError } from '../middleware/error';
import { fmtDateTime } from '../utils/datetime';
import { hashPassword } from '../utils/password';
import { sendNotice } from '../utils/notify';
import { logger } from '../utils/logger';
import type { ReqUser } from '../types';

/**
 * 用户注册与管理员审核。
 * 普通角色注册即生效;注册管理员进入 pending 状态,由现有(active)管理员审核:
 * 通过 → active 可登录;拒绝 → 删除待审账号(可重新注册)。
 */

export interface RegisterUserInput {
  username: string;
  password: string;
  name: string;
  role: string;
  phone: string;
  email?: string;
}

/** 注册建号(唯一性校验后插入)。pending=true 时建为待审核状态 */
export function registerUser(input: RegisterUserInput, pending: boolean): { id: number; status: 'pending' | 'active' } {
  if (db.prepare('SELECT id FROM users WHERE username = ?').get(input.username)) {
    throw new AppError(409, '工号已存在');
  }
  if (db.prepare('SELECT id FROM users WHERE phone = ?').get(input.phone)) {
    throw new AppError(409, '该手机号已被注册');
  }
  if (input.email && db.prepare('SELECT id FROM users WHERE email = ?').get(input.email)) {
    throw new AppError(409, '该邮箱已被注册');
  }
  const status = pending ? 'pending' : 'active';
  const info = db
    .prepare(
      `INSERT INTO users (username, password, name, role, phone, email, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(input.username, hashPassword(input.password), input.name, input.role, input.phone, input.email ?? null, status, fmtDateTime());
  return { id: Number(info.lastInsertRowid), status };
}

/** 待审管理员的目标校验:必须存在且处于 pending */
function mustPendingUser(id: number): { id: number; username: string; name: string } {
  const row = db.prepare('SELECT id, username, name FROM users WHERE id = ?').get(id) as
    | { id: number; username: string; name: string }
    | undefined;
  if (!row) throw new AppError(404, '用户不存在');
  const { status } = db.prepare('SELECT status FROM users WHERE id = ?').get(id) as { status: string };
  if (status !== 'pending') throw new AppError(409, '该用户不在待审核状态');
  return row;
}

function mustAdminActor(user: ReqUser): void {
  if (user.role !== '管理员') throw new AppError(403, '该操作仅管理员可执行');
}

/** 通过待审管理员:激活并可登录,通知申请人 */
export function approveUser(id: number, actor: ReqUser): void {
  mustAdminActor(actor);
  const target = mustPendingUser(id);
  db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(id);
  sendNotice([id], '管理员账号审核通过', `您注册的管理员账号(${target.username})已被 ${actor.name} 审核通过,现在可以登录了。`);
  logger.info({ userId: id, username: target.username, by: actor.username }, '待审管理员已通过');
}

/** 拒绝待审管理员:删除待审账号(可重新注册),记录日志 */
export function rejectUser(id: number, actor: ReqUser): void {
  mustAdminActor(actor);
  const target = mustPendingUser(id);
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  logger.info({ userId: id, username: target.username, by: actor.username }, '待审管理员已拒绝(账号删除)');
}

/**
 * 管理员注销他人账号(物理删除)。
 * 约束:不能注销自己(走个人中心)、内置 admin 不可注销(保证系统始终有可用管理员)。
 * 清理:AI 会话与消息、站内信、用户行;病例流转记录中的操作人姓名为快照冗余,保留显示。
 * 删除后该用户 token 立即失效(鉴权查不到用户即 401);工号释放,可被重新注册。
 */
export function adminDeleteUser(id: number, actor: ReqUser): void {
  mustAdminActor(actor);
  if (id === actor.id) throw new AppError(400, '不能注销自己，请在个人中心操作');
  const row = db.prepare('SELECT id, username, name FROM users WHERE id = ?').get(id) as
    | { id: number; username: string; name: string }
    | undefined;
  if (!row) throw new AppError(404, '用户不存在');
  if (row.username === 'admin') throw new AppError(403, '内置管理员账号不可注销');
  db.prepare('DELETE FROM ai_messages WHERE conversation_id IN (SELECT id FROM ai_conversations WHERE user_id = ?)').run(id);
  db.prepare('DELETE FROM ai_conversations WHERE user_id = ?').run(id);
  db.prepare('DELETE FROM messages WHERE user_id = ?').run(id);
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  logger.info({ userId: id, username: row.username, name: row.name, by: actor.username }, '管理员注销他人账号');
}
