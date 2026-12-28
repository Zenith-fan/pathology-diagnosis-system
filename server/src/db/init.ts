import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './index';
import { seed, ensureAiDemoCases } from './seed';
import { runMigrations } from './migrations';
import { migrateReportsImagesToFiles } from '../utils/imageStore';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * 初始化:建基线表(schema.sql,新库)→ 版本化迁移(老库)→ 空库写入演示数据 → 图片落盘迁移。
 * schema.sql 定义"最新"全量结构(新库直接建全);migrations.ts 里的版本迁移负责把老库补齐
 * (迁移内部自带列存在性判断,与新库重复执行无害)。
 */
export function initDb(): void {
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  db.exec(schema);
  runMigrations();
  const n = (db.prepare('SELECT COUNT(*) AS n FROM cases').get() as { n: number }).n;
  if (n === 0) seed();
  // 幂等补充乳腺 AI 演示病例（老库也补齐，便于演示 AI 图像分析）
  const addedAiCases = ensureAiDemoCases();
  if (addedAiCases > 0) console.log(`已补充 ${addedAiCases} 例乳腺 AI 演示病例。`);
  // 内嵌 dataURL 图片迁移落盘(幂等;置于 seed 之后,首次建库的种子图片同轮即落盘)
  migrateReportsImagesToFiles();
}
