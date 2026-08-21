import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './index';
import { seed } from './seed';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** 建表；空库时写入演示数据（幂等：cases 已有数据则跳过 seed） */
export function initDb(): void {
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  db.exec(schema);
  migrateUsersTable();
  migrateReportsTable();
  const n = (db.prepare('SELECT COUNT(*) AS n FROM cases').get() as { n: number }).n;
  if (n === 0) seed();
}

/** 老库平滑升级：users 表补齐个人中心新列（幂等） */
function migrateUsersTable(): void {
  const cols = new Set(
    (db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>).map((c) => c.name),
  );
  if (!cols.has('gender')) db.exec("ALTER TABLE users ADD COLUMN gender TEXT CHECK (gender IN ('男','女'))");
  if (!cols.has('bio')) db.exec("ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT ''");
  if (!cols.has('avatar')) db.exec('ALTER TABLE users ADD COLUMN avatar TEXT');
}

/** 老库平滑升级：reports 表补齐报告图片列（幂等） */
function migrateReportsTable(): void {
  const cols = new Set(
    (db.prepare('PRAGMA table_info(reports)').all() as Array<{ name: string }>).map((c) => c.name),
  );
  if (!cols.has('gross_images')) db.exec("ALTER TABLE reports ADD COLUMN gross_images TEXT NOT NULL DEFAULT '[]'");
  if (!cols.has('micro_images')) db.exec("ALTER TABLE reports ADD COLUMN micro_images TEXT NOT NULL DEFAULT '[]'");
}
