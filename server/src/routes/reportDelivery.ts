import { Router } from 'express';
import { z } from 'zod';
import type { ReqUser } from '../types';
import { autoReportDraft } from '../services/reportDraftService';
import { listReportDeliveries, sendReportDelivery } from '../services/reportDeliveryService';

/** 报告自动草稿、站内投递与发送记录（挂载于 /api/cases） */
const router = Router();
const idSchema = z.coerce.number().int().positive();
const sendSchema = z.object({
  recipientUserIds: z.array(z.number().int().positive()).min(1, '请选择至少一位收件人'),
  message: z.string().trim().max(4000).optional(),
});

router.post('/:id/report/auto-draft', async (req, res) => {
  const id = idSchema.parse(req.params.id);
  res.json(await autoReportDraft(id, req.user as ReqUser));
});

router.get('/:id/report/deliveries', (req, res) => {
  res.json(listReportDeliveries(idSchema.parse(req.params.id)));
});

/** 站内投递：收件人在「消息通知」中收到提醒，点击直达报告打印/导出 PDF 页面 */
router.post('/:id/report/deliveries/send', async (req, res) => {
  const id = idSchema.parse(req.params.id);
  const body = sendSchema.parse(req.body);
  res.json(await sendReportDelivery(id, body, req.user as ReqUser));
});

export default router;