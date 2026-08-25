import { del, get, post } from './client';
import { getToken } from './client';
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

export interface AiPendingAction {
  caseId: number;
  pathologyNo: string;
  action: 'void' | 'reject';
  remark: string;
}

export interface AiChatResult {
  reply: string;
  conversationId: number;
  openCase?: { caseId: number; pathologyNo: string };
  pendingAction?: AiPendingAction;
}

/** 非流式聊天(备用) */
export function aiChat(messages: AiMessage[], conversationId?: number): Promise<AiChatResult> {
  return post('/ai/chat', { messages, conversationId });
}

/**
 * SSE 流式聊天:onDelta 增量回调,onDone 收尾(含 openCase/pendingAction)。
 * 返回 false 表示请求失败(错误已 toast)。
 */
export async function aiChatStream(
  messages: AiMessage[],
  conversationId: number | undefined,
  handlers: {
    onDelta: (text: string) => void;
    onDone: (r: { conversationId: number; openCase?: AiChatResult['openCase']; pendingAction?: AiPendingAction }) => void;
  },
): Promise<boolean> {
  const res = await fetch('/api/ai/chat/stream', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}),
    },
    body: JSON.stringify({ messages, conversationId }),
  });
  if (res.status === 401) {
    window.location.href = '/login';
    return false;
  }
  if (!res.ok || !res.body) {
    const json = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new Error(json?.message ?? `请求失败 (${res.status})`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const parts = buf.split('\n\n');
    buf = parts.pop() ?? '';
    for (const part of parts) {
      const line = part.split('\n').find((l) => l.startsWith('data:'));
      if (!line) continue;
      try {
        const ev = JSON.parse(line.slice(5).trim()) as { type: string; text?: string; message?: string } & {
          conversationId?: number;
          openCase?: AiChatResult['openCase'];
          pendingAction?: AiPendingAction;
        };
        if (ev.type === 'delta' && ev.text) handlers.onDelta(ev.text);
        else if (ev.type === 'done' && ev.conversationId)
          handlers.onDone({ conversationId: ev.conversationId, openCase: ev.openCase, pendingAction: ev.pendingAction });
        else if (ev.type === 'error') throw new Error(ev.message ?? 'AI 调用失败');
      } catch (e) {
        if (e instanceof Error && e.message.includes('AI')) throw e;
        // 其余解析噪声忽略
      }
    }
  }
  return true;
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
