import { del, get, post } from './client';
import type { DiagnosisCategory } from '../types';

export interface AiMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiConversation {
  id: number;
  title: string;
  updated_at: string;
  message_count: number;
}

export function aiChat(
  messages: AiMessage[],
  conversationId?: number,
): Promise<{ reply: string; conversationId: number; openCase?: { caseId: number; pathologyNo: string } }> {
  return post('/ai/chat', { messages, conversationId });
}

export function fetchConversations(): Promise<{ list: AiConversation[] }> {
  return get('/ai/conversations');
}

export function fetchConversationMessages(id: number): Promise<{ list: AiMessage[] }> {
  return get(`/ai/conversations/${id}/messages`);
}

export function deleteConversation(id: number): Promise<{ message: string }> {
  return del(`/ai/conversations/${id}`);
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
