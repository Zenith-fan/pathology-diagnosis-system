import { Router } from 'express';
import { z } from 'zod';
import { createPatient, getPatient, listPatients, suggestPatients, updatePatient } from '../services/patientService';
import { patientInputSchema } from '../utils/validate';

const router = Router();

const pagingSchema = z.object({
  keyword: z.string().trim().optional().default(''),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
});

router.get('/', (req, res) => {
  const q = pagingSchema.parse(req.query);
  res.json(listPatients(q.keyword, q.page, q.pageSize));
});

/** 登记页 AutoComplete 建议（按姓名/住院号） */
router.get('/suggest', (req, res) => {
  const keyword = String(req.query.keyword ?? '').trim();
  if (!keyword) {
    res.json({ list: [] });
    return;
  }
  res.json({ list: suggestPatients(keyword) });
});

router.post('/', (req, res) => {
  const input = patientInputSchema.parse(req.body);
  res.status(201).json(createPatient(input));
});

router.get('/:id', (req, res) => {
  res.json(getPatient(Number(req.params.id)));
});

router.put('/:id', (req, res) => {
  const input = patientInputSchema.parse(req.body);
  res.json(updatePatient(Number(req.params.id), input));
});

export default router;
