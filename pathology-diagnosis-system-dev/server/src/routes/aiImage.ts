import { Router } from 'express';
import { z } from 'zod';
import type { ReqUser } from '../types';
import {
  getAiImageStatus,
  listAiImageResults,
  listRecentAiImageResults,
  mapModelServiceError,
  reviewAiImageResult,
  runAiImageInference,
} from '../services/aiImageService';
import { aiImageInferenceSchema, aiImageReviewSchema } from '../utils/validate';

/** AI 图像辅助诊断：模型服务状态、单图推理、病例历史、医师复核 */
const router = Router();
const idSchema = z.coerce.number().int().positive();

router.get('/status', async (_req, res) => {
  res.json(await getAiImageStatus());
});

router.get('/recent', (req, res) => {
  const limit = z.coerce.number().int().min(1).max(20).optional().default(6).parse(req.query.limit);
  res.json(listRecentAiImageResults(limit));
});

router.post('/inference', async (req, res) => {
  const body = aiImageInferenceSchema.parse(req.body);
  try {
    const result = await runAiImageInference(body.caseId, body.image, req.user as ReqUser);
    res.status(201).json(result);
  } catch (e) {
    throw mapModelServiceError(e);
  }
});

router.get('/cases/:caseId/results', (req, res) => {
  res.json(listAiImageResults(idSchema.parse(req.params.caseId)));
});

router.post('/results/:id/review', (req, res) => {
  const body = aiImageReviewSchema.parse(req.body);
  res.json(reviewAiImageResult(idSchema.parse(req.params.id), body.status, body.remark, req.user as ReqUser));
});

export default router;
