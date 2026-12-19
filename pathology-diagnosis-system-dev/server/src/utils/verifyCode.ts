/**
 * 演示验证码（内存 Map，服务重启失效）。
 * 生产环境接入真实短信/邮件网关时，仅需替换 sendCode 中「返回明文码」为真实发送。
 */

export type CodeScene = 'login' | 'reset';

interface CodeEntry {
  code: string;
  expireAt: number;
  sentAt: number;
  attempts: number;
}

const TTL_MS = 5 * 60 * 1000; // 验证码有效期 5 分钟
const RESEND_INTERVAL_MS = 60 * 1000; // 同号 60 秒内不可重发
const MAX_ATTEMPTS = 5; // 错 5 次作废

const store = new Map<string, CodeEntry>();

export class CodeError extends Error {}

/** 发送验证码，返回明文码（演示模式由接口透出展示） */
export function sendCode(target: string, scene: CodeScene): string {
  const key = `${scene}:${target}`;
  const existing = store.get(key);
  const now = Date.now();
  if (existing && now - existing.sentAt < RESEND_INTERVAL_MS) {
    throw new CodeError('发送过于频繁，请 60 秒后再试');
  }
  const code = String(Math.floor(100000 + Math.random() * 900000));
  store.set(key, { code, expireAt: now + TTL_MS, sentAt: now, attempts: 0 });
  return code;
}

/** 校验验证码（通过即消费，一次性使用） */
export function verifyCode(target: string, scene: CodeScene, code: string): boolean {
  const key = `${scene}:${target}`;
  const entry = store.get(key);
  if (!entry) throw new CodeError('请先获取验证码');
  if (Date.now() > entry.expireAt) {
    store.delete(key);
    throw new CodeError('验证码已过期，请重新获取');
  }
  if (entry.attempts >= MAX_ATTEMPTS) {
    store.delete(key);
    throw new CodeError('错误次数过多，验证码已作废，请重新获取');
  }
  if (entry.code !== code) {
    entry.attempts += 1;
    throw new CodeError('验证码错误');
  }
  store.delete(key); // 验证通过即消费
  return true;
}
