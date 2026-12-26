/**
 * 登录防暴力破解:账号 + IP 双维度失败限流(内存实现,重启清零)。
 * 5 次失败 → 锁定 15 分钟;成功登录即清零。
 */

const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;
const FAILURE_TTL_MS = 15 * 60 * 1000; // 失败记录本身的保留期

interface Attempt {
  failures: number;
  lockedUntil: number;
  lastFailAt: number;
}

const store = new Map<string, Attempt>();

export class RateLimitError extends Error {}

const key = (account: string, ip: string) => `${account}|${ip}`;

function prune(): void {
  const now = Date.now();
  for (const [k, a] of store) {
    if (a.lockedUntil < now && now - a.lastFailAt > FAILURE_TTL_MS) store.delete(k);
  }
}

/** 登录前检查;被锁定时抛 RateLimitError */
export function checkLoginAllowed(account: string, ip: string): void {
  prune();
  const a = store.get(key(account, ip));
  if (a && a.lockedUntil > Date.now()) {
    const left = Math.ceil((a.lockedUntil - Date.now()) / 60000);
    throw new RateLimitError(`失败次数过多,已锁定,请 ${left} 分钟后再试`);
  }
}

/** 记录一次失败;达到阈值则锁定 */
export function recordFailure(account: string, ip: string): void {
  const k = key(account, ip);
  const a = store.get(k) ?? { failures: 0, lockedUntil: 0, lastFailAt: 0 };
  a.failures += 1;
  a.lastFailAt = Date.now();
  if (a.failures >= MAX_FAILURES) {
    a.lockedUntil = Date.now() + LOCK_MS;
    a.failures = 0; // 锁定结束后重新计数
  }
  store.set(k, a);
}

/** 剩余可尝试次数(用于前端提示,避免用户在不知情的情况下连续失败被锁) */
export function getRemainingAttempts(account: string, ip: string): number {
  const a = store.get(key(account, ip));
  return Math.max(0, MAX_FAILURES - (a?.failures ?? 0));
}

/** 登录成功:清零该键 */
export function recordSuccess(account: string, ip: string): void {
  store.delete(key(account, ip));
}
