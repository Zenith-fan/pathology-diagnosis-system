import { Router } from 'express';
import { z } from 'zod';
import type { ReqUser } from '../types';
import { createCase, getCaseDetail, listCases, saveReportDraft, transitionCase, updateCase } from '../services/caseService';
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

export default router;
