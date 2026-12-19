import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { fmtDateTime } from '../utils/datetime';
import type { ReqUser } from '../types';
import { noticeBus } from '../utils/noticeBus';
import { logger } from '../utils/logger';

/** 站内消息中心:流转到新状态时通知对应角色,顶栏铃铛轮询拉取 */
const router = Router();

router.get('/', (req, res) => {
  const user = req.user as ReqUser;
  const list = db
    .prepare('SELECT * FROM messages WHERE user_id = ? ORDER BY id DESC LIMIT 50')
    .all(user.id);
  const unread = (
    db.prepare('SELECT COUNT(*) AS n FROM messages WHERE user_id = ? AND is_read = 0').get(user.id) as { n: number }
  ).n;
  res.json({ list, unread });
});

router.put('/read-all', (req, res) => {
  const user = req.user as ReqUser;
  db.prepare('UPDATE messages SET is_read = 1 WHERE user_id = ?').run(user.id);
  res.json({ message: '已全部标记为已读' });
});


/** SSE 实时推送:新通知落库即推;28s 心跳防中间层断连;连接断开自动清理 */
router.get('/stream', (req, res) => {
  const user = req.user as ReqUser;
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const send = (obj: unknown) => res.write(`data: ${JSON.stringify(obj)}

`);
  const onNotice = () => {
    // 收到事件即重拉列表(轻量,顺带刷新未读数)
    send(fetchMessagesFor(user.id));
  };
  noticeBus.on(`user:${user.id}`, onNotice);
  const heartbeat = setInterval(() => res.write(': ping\n\n'), 28_000);
  req.on('close', () => {
    noticeBus.off(`user:${user.id}`, onNotice);
    clearInterval(heartbeat);
  });
  send({ type: 'connected' });
});

/** 内部复用:拉取该用户消息列表与未读数 */
function fetchMessagesFor(userId: number): { type: string; list: unknown[]; unread: number } {
  const list = db.prepare('SELECT * FROM messages WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(userId);
  const unread = (db.prepare('SELECT COUNT(*) AS n FROM messages WHERE user_id = ? AND is_read = 0').get(userId) as { n: number }).n;
  return { type: 'messages', list, unread };
}

router.put('/:id/read', (req, res) => {
  const user = req.user as ReqUser;
  const id = z.coerce.number().int().positive().parse(req.params.id);
  db.prepare('UPDATE messages SET is_read = 1 WHERE id = ? AND user_id = ?').run(id, user.id);
  res.json({ message: '已读' });
});

export default router;
