import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { dataDir, ensureDataDir } from '../db/paths';
import { config } from '../config';

const TTL_MS = config.tokenTtlDays * 24 * 3600 * 1000;

// secret 持久化在 data 目录，服务重启后已发 token 仍然有效
let cachedSecret: Buffer | null = null;

function getSecret(): Buffer {
  if (cachedSecret) return cachedSecret;
  ensureDataDir();
  const file = path.join(dataDir, 'secret.key');
  if (fs.existsSync(file)) {
    cachedSecret = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex');
  } else {
    const hex = randomBytes(32).toString('hex');
    fs.writeFileSync(file, hex);
    cachedSecret = Buffer.from(hex, 'hex');
  }
  return cachedSecret;
}

/** token 形如 `userId.exp.hmac(userId.exp)`，无第三方依赖 */
export function signToken(userId: number): string {
  const payload = `${userId}.${Date.now() + TTL_MS}`;
  const mac = createHmac('sha256', getSecret()).update(payload).digest('hex');
  return `${payload}.${mac}`;
}

/** 校验通过返回 userId，否则返回 null */
export function verifyToken(token: string): number | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [uid, exp, mac] = parts;
  if (!/^\d+$/.test(uid) || !/^\d+$/.test(exp)) return null;
  const payload = `${uid}.${exp}`;
  const expect = createHmac('sha256', getSecret()).update(payload).digest('hex');
  if (mac.length !== expect.length) return null;
  if (!timingSafeEqual(Buffer.from(mac), Buffer.from(expect))) return null;
  if (Number(exp) < Date.now()) return null;
  const userId = Number(uid);
  return Number.isInteger(userId) ? userId : null;
}
