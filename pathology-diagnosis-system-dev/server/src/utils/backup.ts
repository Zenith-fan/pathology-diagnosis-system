import fs from 'node:fs';
import path from 'node:path';
import { db } from '../db';
import { logger } from './logger';
import { dataDir, ensureDataDir } from '../db/paths';

/**
 * SQLite 定时备份:每天用 better-sqlite3 的 backup API 复制库文件到 server/data/backup/,
 * 保留最近 7 份。backup API 与 WAL 兼容,备份期间不阻塞读写。
 */

const BACKUP_DIR = path.join(dataDir, 'backup');
const KEEP = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export async function runBackup(): Promise<string | null> {
  ensureDataDir();
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('') + '-' + [now.getHours(), now.getMinutes(), now.getSeconds()].map((v) => String(v).padStart(2, '0')).join('');
  const dest = path.join(BACKUP_DIR, `pathology-${stamp}.db`);
  try {
    await db.backup(dest);
  } catch (e) {
    logger.error({ err: e instanceof Error ? e.message : String(e) }, '数据库备份失败');
    return null;
  }
  pruneOldBackups();
  logger.info({ dest }, '数据库已备份');
  return dest;
}

/** 只保留最近 KEEP 份 */
function pruneOldBackups(): void {
  const files = fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => /^pathology-\d{8}-\d{6}\.db$/.test(f))
    .sort()
    .reverse();
  for (const f of files.slice(KEEP)) {
    try {
      fs.unlinkSync(path.join(BACKUP_DIR, f));
    } catch {
      // 忽略单份清理失败
    }
  }
}

/** 进程内定时:启动 30 秒后首备,之后每天一次 */
export function scheduleBackups(): void {
  setTimeout(() => {
    runBackup();
    setInterval(() => runBackup(), DAY_MS);
  }, 30_000).unref?.();
}
