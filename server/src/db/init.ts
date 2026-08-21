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
  const n = (db.prepare('SELECT COUNT(*) AS n FROM cases').get() as { n: number }).n;
  if (n === 0) seed();
}
