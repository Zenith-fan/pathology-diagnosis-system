import { post } from './client';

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
