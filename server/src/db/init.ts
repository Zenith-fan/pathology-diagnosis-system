import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './index';
import { seed } from './seed';
import { migrateReportsImagesToFiles } from '../utils/imageStore';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** 建表；空库时写入演示数据（幂等：cases 已有数据则跳过 seed） */
export function initDb(): void {
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  db.exec(schema);
  migrateUsersTable();
  migrateReportsTable();
  const n = (db.prepare('SELECT COUNT(*) AS n FROM cases').get() as { n: number }).n;
  if (n === 0) seed();
  // 内嵌 dataURL 图片迁移落盘(幂等;置于 seed 之后,首次建库的种子图片同轮即落盘)
  migrateReportsImagesToFiles();
}

/** 老库平滑升级：users 表补齐新列（幂等），并给预置账号回填演示联系方式 */
function migrateUsersTable(): void {
  const cols = new Set(
    (db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>).map((c) => c.name),
  );
  if (!cols.has('gender')) db.exec("ALTER TABLE users ADD COLUMN gender TEXT CHECK (gender IN ('男','女'))");
  if (!cols.has('bio')) db.exec("ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT ''");
  if (!cols.has('avatar')) db.exec('ALTER TABLE users ADD COLUMN avatar TEXT');
  if (!cols.has('phone')) db.exec('ALTER TABLE users ADD COLUMN phone TEXT');
  if (!cols.has('email')) db.exec('ALTER TABLE users ADD COLUMN email TEXT');

  // 预置账号演示联系方式（仅当为空时写入，幂等）
  const DEMO_CONTACTS: Array<[string, string, string]> = [
    ['tech1', '13800000001', 'tech1@demo.hosp.cn'],
    ['patho1', '13800000002', 'patho1@demo.hosp.cn'],
    ['patho2', '13800000003', 'patho2@demo.hosp.cn'],
    ['admin', '13800000004', 'admin@demo.hosp.cn'],
  ];
  for (const [username, phone, email] of DEMO_CONTACTS) {
    db.prepare('UPDATE users SET phone = ?, email = ? WHERE username = ? AND phone IS NULL AND email IS NULL').run(
      phone,
      email,
      username,
    );
  }
}

/** 老库平滑升级：reports 表补齐报告图片列（幂等） */
function migrateReportsTable(): void {
  const cols = new Set(
    (db.prepare('PRAGMA table_info(reports)').all() as Array<{ name: string }>).map((c) => c.name),
  );
  if (!cols.has('gross_images')) db.exec("ALTER TABLE reports ADD COLUMN gross_images TEXT NOT NULL DEFAULT '[]'");
  if (!cols.has('micro_images')) db.exec("ALTER TABLE reports ADD COLUMN micro_images TEXT NOT NULL DEFAULT '[]'");
}
