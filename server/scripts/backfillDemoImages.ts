/**
 * 给现有数据库的演示病例回填模拟病理图片（幂等：仅当该栏当前无图时写入）。
 * 用法：npx tsx server/scripts/backfillDemoImages.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from '../src/db';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(__dirname, '../src/db/demo-images');

const image = (name: string): string | null => {
  const file = path.join(DIR, name);
  return fs.existsSync(file) ? `data:image/png;base64,${fs.readFileSync(file).toString('base64')}` : null;
};
const arr = (names?: string[]): string | null =>
  names ? JSON.stringify(names.map(image).filter((v): v is string => v != null)) : null;

/** 病理号 → 报告配图（与 seed.ts 的演示定义保持一致） */
const MAPPING: Array<{ no: string; gross?: string[]; micro?: string[] }> = [
  { no: '2026-00001', micro: ['hist-gastritis.png'] },
  { no: '2026-00002', gross: ['gross-breast.png'], micro: ['hist-breast-idc.png'] },
  { no: '2026-00003', micro: ['hist-prostate-adeno.png'] },
  { no: '2026-00004', gross: ['gross-ovary.png'], micro: ['hist-ovary-borderline.png'] },
  { no: '2026-00010', micro: ['hist-colon-adenoma.png'] },
  { no: '2026-00011', micro: ['hist-thyroid-follicular.png'] },
  { no: '2026-00014', gross: ['gross-gallbladder.png'] },
  { no: '2026-00015', micro: ['hist-lymphoma.png'] },
];

for (const m of MAPPING) {
  const row = db.prepare('SELECT id, status FROM cases WHERE pathology_no = ?').get(m.no) as
    | { id: number; status: string }
    | undefined;
  if (!row) {
    console.log(`跳过 ${m.no}（不存在）`);
    continue;
  }
  const gross = arr(m.gross);
  const micro = arr(m.micro);
  db.prepare(
    `UPDATE reports SET
       gross_images = CASE WHEN gross_images = '[]' AND ? IS NOT NULL THEN ? ELSE gross_images END,
       micro_images = CASE WHEN micro_images = '[]' AND ? IS NOT NULL THEN ? ELSE micro_images END
     WHERE case_id = ?`,
  ).run(gross, gross, micro, micro, row.id);
  const r = db.prepare('SELECT gross_images, micro_images FROM reports WHERE case_id = ?').get(row.id) as
    | { gross_images: string | null; micro_images: string | null }
    | undefined;
  const count = (s: string | null | undefined): number => {
    try {
      return (JSON.parse(s ?? '[]') as string[]).length;
    } catch {
      return 0;
    }
  };
  console.log(
    `${m.no} (${row.status})  肉眼 ${count(r?.gross_images)} 张 · 镜下 ${count(r?.micro_images)} 张${r ? '' : '  [警告:无报告行]'}`,
  );
}
console.log('回填完成');
