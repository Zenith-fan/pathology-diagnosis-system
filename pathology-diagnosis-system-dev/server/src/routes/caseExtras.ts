import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { AppError } from '../middleware/error';
import { fmtDateTime } from '../utils/datetime';
import type { ReqUser } from '../types';

/**
 * 病例域扩展:标本/蜡块/切片号、免疫组化结果、报告历史版本。
 * 挂载于 /api/cases/:id/... 之下,均要求登录。
 */

/** 病例归属校验(存在即返回) */
function mustCase(id: number): void {
  if (!db.prepare('SELECT id FROM cases WHERE id = ?').get(id)) throw new AppError(404, '病例不存在');
}

/**
 * 写操作守卫:角色白名单 + 病例状态校验。
 * 标本/蜡块/切片 → 技师、管理员;免疫组化 → 初检医师、管理员;
 * 已签发/已作废后实物与结果信息均锁定(医疗记录不可篡改)。
 */
function guardWrite(req: { user?: { role: string } }, id: number, allowed: string[], what: string): void {
  const role = req.user?.role ?? '';
  if (!allowed.includes(role)) throw new AppError(403, `${what}仅 ${allowed.join('/')} 可操作`);
  const row = db.prepare('SELECT status FROM cases WHERE id = ?').get(id) as { status: string } | undefined;
  if (!row) throw new AppError(404, '病例不存在');
  if (row.status === '已签发' || row.status === '已作废') {
    throw new AppError(409, `病例已${row.status},${what}不可修改`);
  }
}

const SPECIMEN_ROLES = ['技师', '管理员'];
const IHC_ROLES = ['初检医师', '管理员'];

const router = Router();

/* ---------------- 标本(取材号/蜡块号/切片号) ---------------- */

router.get('/:id/specimens', (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  mustCase(id);
  const list = db.prepare('SELECT * FROM specimens WHERE case_id = ? ORDER BY id').all(id);
  res.json({ list });
});

const specimenSchema = z.object({
  specimen_no: z.string().trim().min(1, '请填写取材号').max(20),
  block_no: z.string().trim().max(30).optional().default(''),
  slide_no: z.string().trim().max(30).optional().default(''),
  site: z.string().trim().max(60).optional().default(''),
  note: z.string().trim().max(200).optional().default(''),
});

router.post('/:id/specimens', (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  guardWrite(req, id, SPECIMEN_ROLES, '标本信息');
  const body = specimenSchema.parse(req.body);
  const info = db
    .prepare('INSERT INTO specimens (case_id, specimen_no, block_no, slide_no, site, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, body.specimen_no, body.block_no, body.slide_no, body.site, body.note, fmtDateTime());
  res.status(201).json({ item: db.prepare('SELECT * FROM specimens WHERE id = ?').get(Number(info.lastInsertRowid)) });
});

router.put('/:id/specimens/:sid', (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const sid = z.coerce.number().int().positive().parse(req.params.sid);
  guardWrite(req, id, SPECIMEN_ROLES, '标本信息');
  const body = specimenSchema.parse(req.body);
  db.prepare('UPDATE specimens SET specimen_no = ?, block_no = ?, slide_no = ?, site = ?, note = ? WHERE id = ? AND case_id = ?').run(
    body.specimen_no, body.block_no, body.slide_no, body.site, body.note, sid, id,
  );
  res.json({ item: db.prepare('SELECT * FROM specimens WHERE id = ?').get(sid) });
});

router.delete('/:id/specimens/:sid', (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const sid = z.coerce.number().int().positive().parse(req.params.sid);
  guardWrite(req, id, SPECIMEN_ROLES, '标本信息');
  db.prepare('DELETE FROM specimens WHERE id = ? AND case_id = ?').run(sid, id);
  res.json({ message: '已删除' });
});

/* ---------------- 免疫组化结果 ---------------- */

router.get('/:id/ihc', (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  mustCase(id);
  const list = db.prepare('SELECT * FROM ihc_results WHERE case_id = ? ORDER BY id').all(id);
  res.json({ list });
});

const ihcSchema = z.object({
  antibody: z.string().trim().min(1, '请填写抗体名称').max(60),
  positive_rate: z.string().trim().max(30).optional().default(''), // 如 "约80%" / "-"
  intensity: z.string().trim().max(30).optional().default(''), // 1+/2+/3+
  location: z.string().trim().max(60).optional().default(''), // 细胞核/胞膜/胞浆
});

router.post('/:id/ihc', (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  guardWrite(req, id, IHC_ROLES, '免疫组化结果');
  const body = ihcSchema.parse(req.body);
  const info = db
    .prepare('INSERT INTO ihc_results (case_id, antibody, positive_rate, intensity, location, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, body.antibody, body.positive_rate, body.intensity, body.location, fmtDateTime());
  res.status(201).json({ item: db.prepare('SELECT * FROM ihc_results WHERE id = ?').get(Number(info.lastInsertRowid)) });
});

router.put('/:id/ihc/:iid', (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const iid = z.coerce.number().int().positive().parse(req.params.iid);
  guardWrite(req, id, IHC_ROLES, '免疫组化结果');
  const body = ihcSchema.parse(req.body);
  db.prepare('UPDATE ihc_results SET antibody = ?, positive_rate = ?, intensity = ?, location = ? WHERE id = ? AND case_id = ?').run(
    body.antibody, body.positive_rate, body.intensity, body.location, iid, id,
  );
  res.json({ item: db.prepare('SELECT * FROM ihc_results WHERE id = ?').get(iid) });
});

router.delete('/:id/ihc/:iid', (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const iid = z.coerce.number().int().positive().parse(req.params.iid);
  guardWrite(req, id, IHC_ROLES, '免疫组化结果');
  db.prepare('DELETE FROM ihc_results WHERE id = ? AND case_id = ?').run(iid, id);
  res.json({ message: '已删除' });
});

/* ---------------- 报告历史版本 ---------------- */

router.get('/:id/report/versions', (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  mustCase(id);
  const list = db
    .prepare(
      `SELECT id, operator_name, created_at, snapshot FROM report_versions WHERE case_id = ? ORDER BY id DESC LIMIT 50`,
    )
    .all(id) as Array<{ id: number; operator_name: string; created_at: string; snapshot: string }>;
  res.json({
    list: list.map((v) => ({
      id: v.id,
      operator_name: v.operator_name,
      created_at: v.created_at,
      snapshot: JSON.parse(v.snapshot),
    })),
  });
});

export default router;
