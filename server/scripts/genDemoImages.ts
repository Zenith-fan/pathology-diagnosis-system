/**
 * 生成演示用模拟病理图片(H&E 风格示意图,非真实病理图像)。
 * 用法:npx tsx server/scripts/genDemoImages.ts
 * 输出:server/src/db/demo-images/*.png(seed.ts 读取并转 dataURL 存入报告)
 */
import { deflateSync } from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(__dirname, '../src/db/demo-images');

/* ---------------- PNG 编码(零依赖) ---------------- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePNG(w: number, h: number, rgb: Buffer): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolor
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0; // filter: none
    rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ---------------- 画布与工具 ---------------- */

class Canvas {
  readonly w: number;
  readonly h: number;
  readonly data: Buffer;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.data = Buffer.alloc(w * h * 3, 0);
  }

  px(x: number, y: number): [number, number, number] {
    const i = (y * this.w + x) * 3;
    return [this.data[i], this.data[i + 1], this.data[i + 2]];
  }

  /** 叠加混合(alpha 0-1) */
  blend(x: number, y: number, color: [number, number, number], alpha: number): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 3;
    this.data[i] = Math.round(this.data[i] * (1 - alpha) + color[0] * alpha);
    this.data[i + 1] = Math.round(this.data[i + 1] * (1 - alpha) + color[1] * alpha);
    this.data[i + 2] = Math.round(this.data[i + 2] * (1 - alpha) + color[2] * alpha);
  }

  fill(color: [number, number, number]): void {
    for (let i = 0; i < this.data.length; i += 3) {
      this.data[i] = color[0];
      this.data[i + 1] = color[1];
      this.data[i + 2] = color[2];
    }
  }

  /** 高斯圆点(细胞核) */
  dot(cx: number, cy: number, r: number, color: [number, number, number], strength = 1): void {
    const r2 = Math.ceil(r) + 1;
    for (let dy = -r2; dy <= r2; dy++) {
      for (let dx = -r2; dx <= r2; dx++) {
        const d = Math.hypot(dx, dy) / r;
        if (d > 1.4) continue;
        this.blend(Math.round(cx + dx), Math.round(cy + dy), color, strength * Math.max(0, 1 - d * d * 0.7));
      }
    }
  }
}

/** 确定性伪随机(mulberry32) */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 平滑值噪声(粗网格 + 双线性插值) */
function smoothNoise(rand: () => number, cellsX: number, cellsY: number): (x: number, y: number) => number {
  const grid = Array.from({ length: (cellsX + 1) * (cellsY + 1) }, () => rand());
  const at = (gx: number, gy: number) => grid[gy * (cellsX + 1) + gx];
  return (x: number, y: number) => {
    const fx = x * cellsX;
    const fy = y * cellsY;
    const x0 = Math.min(cellsX, Math.floor(fx));
    const y0 = Math.min(cellsY, Math.floor(fy));
    const tx = fx - x0;
    const ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    return (
      at(x0, y0) * (1 - sx) * (1 - sy) + at(Math.min(x0 + 1, cellsX), y0) * sx * (1 - sy) +
      at(x0, Math.min(y0 + 1, cellsY)) * (1 - sx) * sy + at(Math.min(x0 + 1, cellsX), Math.min(y0 + 1, cellsY)) * sx * sy
    );
  };
}

/* ---------------- 镜下所见(H&E 风格) ---------------- */

interface HistOpts {
  seed: number;
  nuclei: number; // 细胞核数量
  nucleusSize: number; // 核平均半径
  glands: number; // 腺管结构数量(0 = 无)
  glandRingDensity: number; // 腺管周围核密度
  baseLight: [number, number, number]; // 间质底色(H&E 粉)
  baseDark: [number, number, number];
  stromaStreaks: boolean; // 纤维条纹
  lymphClusters?: number; // 淋巴细胞巢
}

function histologyImage(w: number, h: number, o: HistOpts): Buffer {
  const rand = rng(o.seed);
  const cv = new Canvas(w, h);
  const tissue = smoothNoise(rand, 9, 7);

  // 间质底色:明暗粉噪
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = tissue(x / w, y / h);
      cv.blend(
        x,
        y,
        [
          o.baseLight[0] * t + o.baseDark[0] * (1 - t),
          o.baseLight[1] * t + o.baseDark[1] * (1 - t),
          o.baseLight[2] * t + o.baseDark[2] * (1 - t),
        ],
        1,
      );
    }
  }

  // 纤维条纹(斜向淡色细线)
  if (o.stromaStreaks) {
    const streakColor: [number, number, number] = [246, 228, 224];
    for (let s = 0; s < 60; s++) {
      const y0 = rand() * h;
      const len = 60 + rand() * 180;
      const k = 0.25 + rand() * 0.4;
      for (let i = 0; i < len; i++) {
        cv.blend(Math.round(i), Math.round(y0 + i * k), streakColor, 0.25);
        cv.blend(Math.round(i + 1), Math.round(y0 + i * k), streakColor, 0.15);
      }
    }
  }

  const nucleus: [number, number, number] = [96, 62, 118]; // 苏木精紫
  const nucleusLight: [number, number, number] = [138, 92, 160];

  // 淋巴细胞巢(密集小核)
  for (let c = 0; c < (o.lymphClusters ?? 0); c++) {
    const cx = rand() * w;
    const cy = rand() * h;
    const r = 30 + rand() * 45;
    for (let i = 0; i < r * r * 0.35; i++) {
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand()) * r;
      cv.dot(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 1.2 + rand() * 0.8, nucleus, 0.85);
    }
  }

  // 腺管结构:淡染腺腔 + 周围环绕的核
  for (let g = 0; g < o.glands; g++) {
    const cx = 60 + rand() * (w - 120);
    const cy = 60 + rand() * (h - 120);
    const gr = 22 + rand() * 30;
    const lumen: [number, number, number] = [250, 236, 232];
    // 腺腔
    for (let dy = -gr; dy <= gr; dy++) {
      for (let dx = -gr; dx <= gr; dx++) {
        const d = Math.hypot(dx, dy) / gr;
        if (d < 0.62) cv.blend(cx + dx, cy + dy, lumen, 0.75 * (1 - d * 0.5));
      }
    }
    // 腺腔内坏死物点缀
    for (let i = 0; i < gr * 1.5; i++) {
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand()) * gr * 0.5;
      cv.dot(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 1 + rand() * 2, [180, 120, 130], 0.4);
    }
    // 环绕的肿瘤性腺上皮核(极性紊乱)
    const ringN = gr * o.glandRingDensity;
    for (let i = 0; i < ringN; i++) {
      const a = (i / ringN) * Math.PI * 2 + rand() * 0.35;
      const rr = gr * (0.66 + rand() * 0.3);
      cv.dot(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, o.nucleusSize * (0.85 + rand() * 0.5), rand() < 0.5 ? nucleus : nucleusLight, 0.9);
    }
  }

  // 弥散散在细胞核
  for (let i = 0; i < o.nuclei; i++) {
    cv.dot(rand() * w, rand() * h, o.nucleusSize * (0.6 + rand() * 0.9), rand() < 0.6 ? nucleus : nucleusLight, 0.55 + rand() * 0.4);
  }

  return encodePNG(w, h, cv.data);
}

/* ---------------- 肉眼所见(大体标本) ---------------- */

function grossImage(w: number, h: number, seed: number, lesion = true): Buffer {
  const rand = rng(seed);
  const cv = new Canvas(w, h);
  const bgNoise = smoothNoise(rand, 8, 6);

  // 手术洞巾背景(深蓝灰)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = bgNoise(x / w, y / h);
      cv.blend(x, y, [52 + t * 14, 64 + t * 12, 78 + t * 10], 1);
    }
  }

  // 标本主体:不规则超椭圆 + 脂肪/实质杂色
  const cx = w * 0.5;
  const cy = h * 0.52;
  const rx = w * 0.36;
  const ry = h * 0.38;
  const wob = smoothNoise(rand, 6, 6);
  const fleshLight: [number, number, number] = [216, 156, 138];
  const fleshDark: [number, number, number] = [178, 118, 104];
  const fat: [number, number, number] = [232, 208, 180];
  const speck = smoothNoise(rand, 40, 30);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = (x - cx) / rx;
      const ny = (y - cy) / ry;
      const ang = Math.atan2(ny, nx);
      const edge = 1 + (wob(Math.cos(ang) * 0.5 + 0.5, Math.sin(ang) * 0.5 + 0.5) - 0.5) * 0.25;
      const d = Math.hypot(nx, ny) / edge;
      if (d > 1.02) continue;
      const sp = speck(x / w, y / h);
      let color: [number, number, number] = [
        fleshDark[0] + (fleshLight[0] - fleshDark[0]) * (1 - d * 0.6),
        fleshDark[1] + (fleshLight[1] - fleshDark[1]) * (1 - d * 0.6),
        fleshDark[2] + (fleshLight[2] - fleshDark[2]) * (1 - d * 0.6),
      ];
      // 脂肪斑
      if (sp > 0.72) {
        const a = Math.min(1, (sp - 0.72) * 4);
        color = [color[0] * (1 - a) + fat[0] * a, color[1] * (1 - a) + fat[1] * a, color[2] * (1 - a) + fat[2] * a];
      }
      cv.blend(x, y, color, 1);
    }
  }

  // 病灶:切面灰白结节区
  if (lesion) {
    const lx = cx + rx * (rand() * 0.3 - 0.15);
    const ly = cy + ry * (rand() * 0.3 - 0.15);
    const lr = Math.min(rx, ry) * (0.42 + rand() * 0.15);
    const lwob = smoothNoise(rand, 5, 5);
    const scar: [number, number, number] = [206, 186, 182];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const nx = (x - lx) / lr;
        const ny = (y - ly) / lr;
        const ang = Math.atan2(ny, nx);
        const edge = 1 + (lwob(Math.cos(ang) * 0.5 + 0.5, Math.sin(ang) * 0.5 + 0.5) - 0.5) * 0.5;
        const d = Math.hypot(nx, ny) / edge;
        if (d > 1) continue;
        const a = Math.max(0, 1 - d) * 0.8;
        cv.blend(x, y, scar, a);
        if (rand() < 0.02) cv.dot(x, y, 2, [160, 130, 140], 0.5); // 结节内颗粒
      }
    }
  }

  // 比例尺(白色线段,代表 1cm)
  const sy = h - 26;
  const sx = w - 130;
  const len = 100;
  for (let i = 0; i < len; i++) {
    cv.blend(sx + i, sy, [255, 255, 255], 0.95);
    cv.blend(sx + i, sy + 1, [255, 255, 255], 0.95);
  }
  for (const tx of [sx, sx + len - 1]) {
    for (let t = 0; t < 7; t++) {
      cv.blend(tx, sy - t + 3, [255, 255, 255], 0.95);
    }
  }

  return encodePNG(w, h, cv.data);
}

/* ---------------- 生成清单 ---------------- */

const W = 640;
const H = 480;

const PINK_L: [number, number, number] = [242, 214, 208];
const PINK_D: [number, number, number] = [224, 184, 182];

const FILES: Array<{ name: string; buf: Buffer; caption: string }> = [
  {
    name: 'hist-gastritis.png',
    caption: '慢性胃炎(腺体减少+肠化)',
    buf: histologyImage(W, H, { seed: 11, nuclei: 700, nucleusSize: 2.1, glands: 5, glandRingDensity: 4.5, baseLight: PINK_L, baseDark: PINK_D, stromaStreaks: true, lymphClusters: 3 }),
  },
  {
    name: 'hist-breast-idc.png',
    caption: '浸润性导管癌(不规则腺管+核异型)',
    buf: histologyImage(W, H, { seed: 22, nuclei: 950, nucleusSize: 2.6, glands: 7, glandRingDensity: 6.5, baseLight: [238, 206, 204], baseDark: [214, 172, 176], stromaStreaks: true }),
  },
  {
    name: 'hist-prostate-adeno.png',
    caption: '前列腺腺癌(筛状结构)',
    buf: histologyImage(W, H, { seed: 33, nuclei: 800, nucleusSize: 2.2, glands: 9, glandRingDensity: 5, baseLight: [244, 218, 210], baseDark: [226, 190, 188], stromaStreaks: false }),
  },
  {
    name: 'hist-ovary-borderline.png',
    caption: '浆液性交界性肿瘤(乳头状结构)',
    buf: histologyImage(W, H, { seed: 44, nuclei: 850, nucleusSize: 2.3, glands: 6, glandRingDensity: 7, baseLight: PINK_L, baseDark: PINK_D, stromaStreaks: true, lymphClusters: 1 }),
  },
  {
    name: 'hist-colon-adenoma.png',
    caption: '管状腺瘤(腺体拥挤)',
    buf: histologyImage(W, H, { seed: 55, nuclei: 780, nucleusSize: 2.2, glands: 8, glandRingDensity: 5.5, baseLight: [240, 214, 200], baseDark: [222, 188, 182], stromaStreaks: false }),
  },
  {
    name: 'hist-thyroid-follicular.png',
    caption: '甲状腺滤泡性肿瘤(大小较一致滤泡)',
    buf: histologyImage(W, H, { seed: 66, nuclei: 650, nucleusSize: 2.0, glands: 10, glandRingDensity: 4, baseLight: [246, 222, 214], baseDark: [230, 198, 196], stromaStreaks: true }),
  },
  {
    name: 'hist-lymphoma.png',
    caption: '淋巴结异型淋巴细胞弥漫浸润',
    buf: histologyImage(W, H, { seed: 77, nuclei: 300, nucleusSize: 2.4, glands: 0, glandRingDensity: 0, baseLight: [236, 210, 210], baseDark: [212, 178, 184], stromaStreaks: false, lymphClusters: 9 }),
  },
  { name: 'gross-breast.png', caption: '乳腺肿物大体(切面灰白结节)', buf: grossImage(W, H, 101, true) },
  { name: 'gross-ovary.png', caption: '卵巢囊实性肿物大体', buf: grossImage(W, H, 202, true) },
  { name: 'gross-gallbladder.png', caption: '胆囊大体标本', buf: grossImage(W, H, 303, false) },
];

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const f of FILES) {
  fs.writeFileSync(path.join(OUT_DIR, f.name), f.buf);
  console.log(`${f.name.padEnd(28)} ${(f.buf.length / 1024).toFixed(0).padStart(4)} KB  ${f.caption}`);
}
console.log(`\n共 ${FILES.length} 张 → ${OUT_DIR}`);
