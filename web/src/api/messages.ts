import { get, getToken, put } from './client';

export interface MessageRow {
  id: number;
  title: string;
  content: string;
  case_id: number | null;
  link: string | null;
  is_read: number;
  created_at: string;
}

export function fetchMessages(): Promise<{ list: MessageRow[]; unread: number }> {
  return get('/messages');
}

export function markMessageRead(id: number): Promise<{ message: string }> {
  return put(`/messages/${id}/read`);
}

export function markAllMessagesRead(): Promise<{ message: string }> {
  return put('/messages/read-all');
}

/** SSE 实时订阅:新通知即回调;返回清理函数 */
export function subscribeMessages(onMessages: (r: { list: MessageRow[]; unread: number }) => void): () => void {
  const token = getToken();
  const url = `/api/messages/stream${token ? `?token=${token}` : ''}`;
  const es = new EventSource(url);
  es.onmessage = (ev) => {
    try {
      const j = JSON.parse(ev.data) as { type?: string; list?: MessageRow[]; unread?: number };
      if (j.type === 'messages' && Array.isArray(j.list)) onMessages({ list: j.list, unread: j.unread ?? 0 });
    } catch {
      // 忽略心跳/解析噪声
    }
  };
  return () => es.close();
}
