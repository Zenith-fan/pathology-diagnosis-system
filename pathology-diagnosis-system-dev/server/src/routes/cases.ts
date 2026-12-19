import { Router } from 'express';
import { db } from '../db';
import { z } from 'zod';
import type { ReqUser } from '../types';
import { createCase, deleteCase, getCaseDetail, listCases, saveReportDraft, transitionCase, updateCase } from '../services/caseService';
import { createCaseSchema, reportSchema, transitionSchema, updateCaseSchema } from '../utils/validate';

const router = Router();

const listQuerySchema = z.object({
  pathologyNo: z.string().trim().optional().default(''),
  patientName: z.string().trim().optional().default(''),
  visitNo: z.string().trim().optional().default(''),
  status: z.string().trim().optional().default(''),
  specimenType: z.string().trim().optional().default(''),
  dateFrom: z.string().trim().optional().default(''),
  dateTo: z.string().trim().optional().default(''),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
});

const idSchema = z.coerce.number().int().positive();

router.get('/', (req, res) => {
  const q = listQuerySchema.parse(req.query);
  res.json(listCases(q));
});

router.post('/', (req, res) => {
  const input = createCaseSchema.parse(req.body);
  res.status(201).json(createCase(input, req.user as ReqUser));
});

/** 导出当前筛选下的病例列表为 CSV(Excel 可直接打开) */
router.get('/export', (req, res) => {
  const q = listQuerySchema.parse(req.query);
  const { list } = listCases({ ...q, page: 1, pageSize: 5000 });
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const header = ['病理号', '患者', '性别', '年龄', '就诊', '住院/门诊号', '送检科室', '送检医生', '标本类型', '取材部位', '标本数量', '状态', '登记时间', '病理诊断'].map(esc).join(',');
  const rows = list.map((r) =>
    [
      r.pathology_no, r.patient_name, r.patient_gender, `${r.patient_age}${r.patient_age_unit}`,
      r.visit_type, r.visit_no, r.department, r.submitting_doctor, r.specimen_type, r.body_site,
      r.specimen_count, r.status, r.received_at,
      (db.prepare('SELECT diagnosis FROM reports WHERE case_id = ?').get(r.id) as { diagnosis: string }).diagnosis,
    ]
      .map(esc)
      .join(','),
  );
  const bom = JSON.parse('"\ufeff"'); // BOM:Excel 中文识别
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="cases-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(bom + header + '\n' + rows.join('\n'));
});

router.get('/:id', (req, res) => {
  res.json(getCaseDetail(idSchema.parse(req.params.id)));
});

router.put('/:id', (req, res) => {
  const input = updateCaseSchema.parse(req.body);
  res.json(updateCase(idSchema.parse(req.params.id), input));
});

router.put('/:id/report', (req, res) => {
  const input = reportSchema.parse(req.body);
  res.json(saveReportDraft(idSchema.parse(req.params.id), input, req.user as ReqUser));
});

/** 统一状态流转端点：校验/权限/事件写入集中于此 */
router.post('/:id/transitions', (req, res) => {
  const input = transitionSchema.parse(req.body);
  res.json(transitionCase(idSchema.parse(req.params.id), input.action, input.remark, input.report, req.user as ReqUser));
});

/** 物理删除病例(仅管理员;级联清理关联数据与图片,操作记入服务端日志) */
router.delete('/:id', (req, res) => {
  const id = idSchema.parse(req.params.id);
  const remark = z.string().trim().max(200).optional().default('').parse((req.body as { remark?: unknown } | undefined)?.remark);
  deleteCase(id, req.user as ReqUser, remark);
  res.json({ message: '病例已删除' });
});

export default router;
