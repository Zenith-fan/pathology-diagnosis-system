import { Router } from 'express';
import { aiChatSchema, aiDiagnosisDraftSchema, aiReportDraftSchema } from '../utils/validate';
import { aiChat, aiDiagnosisDraft, aiReportDraft } from '../services/aiService';

/** AI 小助手：聊天与报告草稿生成（均需登录，防止 API key 被匿名消耗） */
const router = Router();

router.post('/chat', async (req, res) => {
  const body = aiChatSchema.parse(req.body);
  const reply = await aiChat(body.messages);
  res.json({ reply });
});

router.post('/report-draft', async (req, res) => {
  const body = aiReportDraftSchema.parse(req.body);
  const draft = await aiReportDraft(body.caseId, body.section, body.keywords, body.images);
  res.json({ draft });
});

router.post('/diagnosis-draft', async (req, res) => {
  const body = aiDiagnosisDraftSchema.parse(req.body);
  const r = await aiDiagnosisDraft(
    body.caseId,
    { grossDescription: body.grossDescription, microscopicDescription: body.microscopicDescription },
    body.images,
  );
  res.json(r);
});

export default router;
