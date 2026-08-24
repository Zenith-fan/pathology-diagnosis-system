import { post } from './client';
import type { DiagnosisCategory } from '../types';

export interface AiMessage {
  role: 'user' | 'assistant';
  content: string;
}

export function aiChat(messages: AiMessage[]): Promise<{ reply: string }> {
  return post('/ai/chat', { messages });
}

export function aiReportDraft(
  caseId: number,
  section: 'gross' | 'micro',
  keywords: string,
  images?: string[],
): Promise<{ draft: string }> {
  return post('/ai/report-draft', { caseId, section, keywords, images });
}

/** AI 辅助诊断：根据已填写的肉眼/镜下所见生成诊断草稿 + 备注 + 诊断分类 */
export function aiDiagnosisDraft(
  caseId: number,
  report: { grossDescription: string; microscopicDescription: string },
  images?: string[],
): Promise<{ draft: string; remark: string; category: DiagnosisCategory | null }> {
  return post('/ai/diagnosis-draft', { caseId, ...report, images });
}
