import { del, get, post } from './client';
import type { MyActivities } from '../types';

export function fetchMyActivities(): Promise<MyActivities> {
  return get('/users/me/activities');
}

/* ---------------- 用户管理(管理员审核) ---------------- */

export interface UserAdminRow {
  id: number;
  username: string;
  name: string;
  role: string;
  status: 'pending' | 'active';
  phone: string | null;
  email: string | null;
  created_at: string;
}

export function fetchUsers(): Promise<{ list: UserAdminRow[]; total: number }> {
  return get('/users');
}

export function approveUser(id: number): Promise<{ message: string }> {
  return post(`/users/${id}/approve`);
}

export function rejectUser(id: number): Promise<{ message: string }> {
  return post(`/users/${id}/reject`);
}

export interface UserDirectoryRow {
  id: number;
  username: string;
  name: string;
  role: string;
}

/** 在职用户通讯录(报告站内投递选择收件人) */
export function fetchUserDirectory(): Promise<{ list: UserDirectoryRow[] }> {
  return get('/users/directory');
}
/** 管理员注销他人账号(物理删除;不能注销自己与内置 admin) */
export function adminDeleteUser(id: number): Promise<{ message: string }> {
  return del(`/users/${id}`);
}
