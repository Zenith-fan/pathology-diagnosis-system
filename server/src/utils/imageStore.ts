import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { db } from '../db';
import { dataDir } from '../db/paths';

/**
 * 报告图片文件存储:数据库只存相对 URL(/api/uploads/<随机名>),文件落盘 server/data/uploads。
 * 解决 base64 内嵌导致的库膨胀与 8MB 请求体压力。
 * 说明:静态服务不带鉴权(随机文件名不可枚举),演示系统可接受。
 */

export const uploadsDir = path.join(dataDir, 'uploads');

const DATAURL_RE = /^data:image\/(png|jpe?g|gif|webp);base64,([A-Za-z0-9+/=]+)$/;
const EXT_BY_MIME: Record<string, string> = {
  png: 'png',
  jpeg: 'jpg',
  jpg: 'jpg',
  gif: 'gif',
  webp: 'webp',
};
export const STORED_PATH_RE = /^\/api\/uploads\/([A-Za-z0-9_-]{8,40})\.(png|jpe?g|gif|webp)$/;

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

export function ensureUploadsDir(): void {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

/** dataURL → 落盘,返回公开路径;非法/超限抛错 */
export function saveDataUrl(dataUrl: string): string {
  const m = dataUrl.match(DATAURL_RE);
  if (!m) throw new Error('图片格式不正确');
  const [, mime, b64] = m;
  if (b64.length > 700_000) throw new Error('单张图片过大'); // 与前端压缩后体积匹配
  ensureUploadsDir();
  const name = `${randomBytes(12).toString('hex')}.${EXT_BY_MIME[mime]}`;
  fs.writeFileSync(path.join(uploadsDir, name), Buffer.from(b64, 'base64'));
  return `/api/uploads/${name}`;
}

/** 已存路径是否有效(格式正确且文件存在) */
export function isValidStoredPath(p: string): boolean {
  const m = p.match(STORED_PATH_RE);
  if (!m) return false;
  return fs.existsSync(path.join(uploadsDir, m[1] + '.' + m[2]));
}

/** 删除已落盘图片（路径格式经校验；文件不存在或非法路径静默忽略） */
export function deleteStoredFile(p: string): void {
  const m = p.match(STORED_PATH_RE);
  if (!m) return;
  try {
    fs.unlinkSync(path.join(uploadsDir, `${m[1]}.${m[2]}`));
  } catch {
    /* 文件已不存在则忽略 */
  }
}

/**
 * 规整图片列表(保存入口):dataURL → 落盘换路径;合法已存路径 → 保留;其余 → 丢弃。
 */
export function normalizeImageList(list: string[] | undefined): string {
  if (!list || list.length === 0) return '[]';
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string' || !item) continue;
    if (item.startsWith('data:image/')) {
      try {
        out.push(saveDataUrl(item));
      } catch {
        // 单张非法:丢弃,不阻断整次保存
      }
    } else if (isValidStoredPath(item)) {
      out.push(item);
    }
  }
  return JSON.stringify(out);
}

/**
 * 已存路径 → dataURL(AI 视觉模型用);dataURL 原样返回。
 * 服务端再压缩:最长边 1024px、JPEG q0.8——大图直传模型会超 token 限制且响应慢。
 */
export async function toDataUrlForLlm(p: string): Promise<string | null> {
  if (p.startsWith('data:image/')) return p;
  const m = p.match(STORED_PATH_RE);
  if (!m) return null;
  try {
    const buf = fs.readFileSync(path.join(uploadsDir, `${m[1]}.${m[2]}`));
    const compressed = await compressForLlm(buf);
    return `data:image/jpeg;base64,${compressed.toString('base64')}`;
  } catch {
    return null;
  }
}

const MAX_LLM_EDGE = 1024;

/** 服务端压缩(纯 JS,无原生依赖);已是小图则尽量保真仍转 JPEG 统一格式 */
async function compressForLlm(buf: Buffer): Promise<Buffer> {
  const { Jimp } = await import('jimp');
  const img = await Jimp.read(buf);
  const scale = Math.min(MAX_LLM_EDGE / img.width, MAX_LLM_EDGE / img.height, 1);
  if (scale < 1) img.resize({ w: Math.max(1, Math.round(img.width * scale)), h: Math.max(1, Math.round(img.height * scale)) });
  return img.getBuffer('image/jpeg', { quality: 80 });
}

/** 一次性迁移:把 reports 中残留的 dataURL 图片落盘换路径(幂等) */
export function migrateReportsImagesToFiles(): void {
  const rows = db
    .prepare(
      `SELECT case_id, gross_images, micro_images FROM reports
       WHERE gross_images LIKE '%data:image/%' OR micro_images LIKE '%data:image/%'`,
    )
    .all() as Array<{ case_id: number; gross_images: string; micro_images: string }>;
  if (rows.length === 0) return;
  ensureUploadsDir();
  const update = db.prepare('UPDATE reports SET gross_images = ?, micro_images = ? WHERE case_id = ?');
  let migrated = 0;
  for (const row of rows) {
    const conv = (json: string): string => {
      let list: string[];
      try {
        list = JSON.parse(json) as string[];
      } catch {
        return json;
      }
      let changed = false;
      const out = list.map((item) => {
        if (typeof item === 'string' && item.startsWith('data:image/')) {
          try {
            changed = true;
            return saveDataUrl(item);
          } catch {
            return item;
          }
        }
        return item;
      });
      return changed ? JSON.stringify(out) : json;
    };
    const g = conv(row.gross_images);
    const m = conv(row.micro_images);
    if (g !== row.gross_images || m !== row.micro_images) {
      update.run(g, m, row.case_id);
      migrated += 1;
    }
  }
  if (migrated > 0) {
    console.log(`图片存储迁移:${migrated} 例报告的内嵌图片已落盘`);
    db.pragma('wal_checkpoint(TRUNCATE)');
    db.exec('VACUUM'); // 迁移释放大量 TEXT 后回收空间
  }
}
