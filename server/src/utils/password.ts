import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';

const BCRYPT_COST = 12;

/** 口令散列:bcrypt 加盐(cost=12),抗彩虹表与 GPU 暴力破解 */
export function hashPassword(plain: string): string {
  return bcrypt.hashSync(plain, BCRYPT_COST);
}

/** 旧版无盐 SHA-256(仅用于历史口令的兼容校验与透明升级) */
export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

const isBcrypt = (stored: string) => /^\$2[aby]\$/.test(stored);

/**
 * 校验口令。兼容两类存量散列:
 * - bcrypt(现行):直接比对
 * - 旧 SHA-256:比对通过后返回明文的 bcrypt 散列,调用方负责透明升级入库
 * 返回 null 表示口令错误。
 */
export function verifyPassword(plain: string, stored: string): string | null {
  if (isBcrypt(stored)) {
    return bcrypt.compareSync(plain, stored) ? stored : null;
  }
  if (stored === sha256(plain)) {
    return hashPassword(plain); // 透明升级
  }
  return null;
}
