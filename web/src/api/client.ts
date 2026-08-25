import { toast } from '../components/MessageBridge';

const TOKEN_KEY = 'pathology_token';

/**
 * token 双存储:「记住我」→ localStorage(关浏览器不丢,随 token TTL 过期),
 * 默认 → sessionStorage(关浏览器即登出)。读取时 localStorage 优先。
 */
export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY) ?? sessionStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null, remember = false): void {
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  if (token) (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token);
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) {
    setToken(null);
    if (window.location.pathname !== '/login') window.location.href = '/login';
    throw new Error('未登录或会话已过期');
  }
  const json = (await res.json().catch(() => null)) as { message?: string } | null;
  if (!res.ok) {
    const msg = json?.message ?? `请求失败 (${res.status})`;
    toast().error(msg);
    throw new Error(msg);
  }
  return json as T;
}

export const get = <T>(path: string): Promise<T> => request<T>('GET', path);
export const post = <T>(path: string, body?: unknown): Promise<T> => request<T>('POST', path, body);
export const put = <T>(path: string, body?: unknown): Promise<T> => request<T>('PUT', path, body);
export const del = <T>(path: string, body?: unknown): Promise<T> => request<T>('DELETE', path, body);
