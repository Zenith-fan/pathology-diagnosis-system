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

/** 改密后用服务端新签发的 token 原地替换旧 token，保持原存储位置(localStorage/sessionStorage) */
export function replaceToken(token: string): void {
  if (localStorage.getItem(TOKEN_KEY) != null) localStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.setItem(TOKEN_KEY, token);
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
  // 登录接口的 401 表示「账号或密码错误」，不是会话过期：
  // 不能吞掉提示，否则用户以为卡住而连续点击，很快触发失败锁定。
  if (res.status === 401 && !path.startsWith('/auth/login')) {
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
