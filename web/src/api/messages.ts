import { get, put } from './client';

export interface MessageRow {
  id: number;
  title: string;
  content: string;
  case_id: number | null;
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
