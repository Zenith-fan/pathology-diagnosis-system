import { EventEmitter } from 'node:events';

/**
 * 站内通知事件总线:消息落库后按 userId 广播,SSE 端点(/api/messages/stream)订阅转发。
 * 单进程内存实现(与限流器同级别),进程重启仅丢失在线连接,重连自动恢复。
 */
export const noticeBus = new EventEmitter();
noticeBus.setMaxListeners(200); // 每个在线标签页一个监听器

export function emitNotice(userIds: number[], payload: unknown): void {
  for (const uid of userIds) noticeBus.emit(`user:${uid}`, payload);
}
