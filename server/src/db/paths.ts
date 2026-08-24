import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from '../config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** 数据目录：默认源码相对 server/data；.env 的 DATA_DIR 可覆盖(部署/测试用) */
export const dataDir = path.isAbsolute(config.dataDir)
  ? config.dataDir
  : path.resolve(__dirname, '../../../', config.dataDir);

export function ensureDataDir(): void {
  fs.mkdirSync(dataDir, { recursive: true });
}
