import { del, get, post, put } from './client';
import type { MeUser, Role, User } from '../types';

/** 账密登录：账号 = 工号 / 手机号 / 邮箱 */
export function login(account: string, password: string): Promise<{ token: string; user: User }> {
  return post('/auth/login', { account, password });
}

/** 验证码登录（手机号/邮箱 + 6 位验证码） */
export function loginByCode(account: string, code: string): Promise<{ token: string; user: User }> {
  return post('/auth/login-by-code', { account, code });
}

/** 发送验证码（演示模式：返回 demoCode 由页面展示） */
export function sendCode(
  account: string,
  scene: 'login' | 'reset',
): Promise<{ demoCode: string; message: string }> {
  return post('/auth/code/send', { account, scene });
}

/** 找回密码：验证码校验通过后重置 */
export function resetPassword(account: string, code: string, newPassword: string): Promise<{ message: string }> {
  return post('/auth/forgot/reset', { account, code, newPassword });
}

/** 注册:普通角色返回 token(即登录);管理员待审核时仅返回 message,需管理员审核后登录 */
export function register(payload: {
  username: string;
  password: string;
  name: string;
  role: Role;
  phone: string;
  email?: string;
}): Promise<{ token: string; user: User } | { message: string }> {
  return post('/auth/register', payload);
}

export function me(): Promise<{ user: MeUser | null }> {
  return get('/auth/me');
}

export function fetchMeta(): Promise<import('../types').Meta> {
  return get('/meta');
}

export function updateMe(payload: {
  name: string;
  gender?: '男' | '女' | null;
  bio?: string;
  avatar?: string | null;
  phone?: string | null;
  email?: string | null;
}): Promise<{ user: MeUser }> {
  return put('/auth/me', payload);
}

/** 改密成功后服务端同时返回新 token（旧 token 已吊销），调用方需用 replaceToken 更新本地凭证 */
export function changePassword(oldPassword: string, newPassword: string): Promise<{ message: string; token?: string }> {
  return put('/auth/password', { oldPassword, newPassword });
}

/** 注销账号（需当前密码验证） */
export function deleteMe(password: string): Promise<{ message: string }> {
  return del('/auth/me', { password });
}
