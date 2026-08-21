import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** 数据目录固定为 server/data（相对源码定位，与启动 cwd 无关） */
export const dataDir = path.resolve(__dirname, '../../data');

export function ensureDataDir(): void {
  fs.mkdirSync(dataDir, { recursive: true });
}
