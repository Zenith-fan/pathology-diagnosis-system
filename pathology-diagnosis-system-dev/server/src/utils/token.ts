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
    cachedSecret = Buffer.from(fs.readFileSync(file, 'utf-8').trim(), 'hex');
  } else {
    const hex = randomBytes(32).toString('hex');
    fs.writeFileSync(file, hex);
    cachedSecret = Buffer.from(hex, 'hex');
  }
  return cachedSecret;
}

/**
 * token 形如 `userId.exp.ver.hmac(userId.exp.ver)`,携带用户级 token_version:
 * 改密/注销时递增版本,旧 token 全部即时失效(主动吊销)。
 */
export function signToken(userId: number, tokenVersion = 0): string {
  const payload = `${userId}.${Date.now() + TTL_MS}.${tokenVersion}`;
  const mac = createHmac('sha256', getSecret()).update(payload).digest('hex');
  return `${payload}.${mac}`;
}

export interface TokenPayload {
  userId: number;
  tokenVersion: number;
}

/** 校验通过返回 {userId, tokenVersion},否则返回 null */
export function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  const [uid, exp, ver, mac] = parts;
  if (!/^\d+$/.test(uid) || !/^\d+$/.test(exp) || !/^\d+$/.test(ver)) return null;
  const payload = `${uid}.${exp}.${ver}`;
  const expect = createHmac('sha256', getSecret()).update(payload).digest('hex');
  if (mac.length !== expect.length) return null;
  if (!timingSafeEqual(Buffer.from(mac), Buffer.from(expect))) return null;
  if (Number(exp) < Date.now()) return null;
  const userId = Number(uid);
  return Number.isInteger(userId) ? { userId, tokenVersion: Number(ver) } : null;
}
