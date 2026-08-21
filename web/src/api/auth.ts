import { get, post, put } from './client';
import type { MeUser, Role, User } from '../types';

export function login(username: string, password: string): Promise<{ token: string; user: User }> {
  return post('/auth/login', { username, password });
}

export function register(payload: {
  username: string;
  password: string;
  name: string;
  role: Role;
}): Promise<{ token: string; user: User }> {
  return post('/auth/register', payload);
}

export function me(): Promise<{ user: MeUser | null }> {
  return get('/auth/me');
}

export function updateMe(payload: {
  name: string;
  gender?: '男' | '女' | null;
  bio?: string;
  avatar?: string | null;
}): Promise<{ user: MeUser }> {
  return put('/auth/me', payload);
}

export function changePassword(oldPassword: string, newPassword: string): Promise<{ message: string }> {
  return put('/auth/password', { oldPassword, newPassword });
}

export function fetchMeta(): Promise<import('../types').Meta> {
  return get('/meta');
}
