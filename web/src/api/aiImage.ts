import { get, post } from './client';
import type { AiImageResult, AiImageReviewStatus, AiImageStatus, RecentAiImageResult } from '../types';

/** AI 图像辅助诊断：模型服务状态、单图推理、病例历史、医师复核 */

export const getAiImageStatus = (): Promise<AiImageStatus> => get<AiImageStatus>('/ai-image/status');

export const runAiImageInference = (caseId: number, image: string): Promise<AiImageResult> =>
  post<AiImageResult>('/ai-image/inference', { caseId, image });

export const listAiImageResults = (caseId: number): Promise<{ list: AiImageResult[] }> =>
  get<{ list: AiImageResult[] }>(`/ai-image/cases/${caseId}/results`);

export const listRecentAiImageResults = (limit = 6): Promise<{ list: RecentAiImageResult[] }> =>
  get<{ list: RecentAiImageResult[] }>(`/ai-image/recent?limit=${limit}`);

export const reviewAiImageResult = (
  id: number,
  status: Exclude<AiImageReviewStatus, 'pending'>,
  remark?: string,
): Promise<AiImageResult> => post<AiImageResult>(`/ai-image/results/${id}/review`, { status, remark });
