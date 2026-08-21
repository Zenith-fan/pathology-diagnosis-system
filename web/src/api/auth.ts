import { get, post } from './client';
import type { User } from '../types';

export function login(username: string, password: string): Promise<{ token: string; user: User }> {
  return post('/auth/login', { username, password });
}

export function me(): Promise<{ user: User | null }> {
  return get('/auth/me');
}

export function fetchMeta(): Promise<import('../types').Meta> {
  return get('/meta');
}
