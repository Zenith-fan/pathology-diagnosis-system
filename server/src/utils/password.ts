import { createHash } from 'node:crypto';

/** 演示系统的口令散列（非生产级，生产环境请换 bcrypt/argon2 + 加盐） */
export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}
