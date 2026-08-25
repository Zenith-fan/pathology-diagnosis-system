import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { AppError } from '../middleware/error';
import { fmtDateTime } from '../utils/datetime';
import { aiChatCore, aiDiagnosisDraft, aiReportDraft, type ChatResult } from '../services/aiService';
import type { ReqUser } from '../types';
import { aiChatSchema, aiDiagnosisDraftSchema, aiReportDraftSchema } from '../utils/validate';

/** AI 助手：聊天(可执行操作+历史会话+SSE 流式)、报告草稿生成（均需登录，防止 API key 被匿名消耗） */
const router = Router();

/** 会话归属校验 */
function ownConversation(convId: number, userId: number): void {
  const conv = db.prepare('SELECT id FROM ai_conversations WHERE id = ? AND user_id = ?').get(convId, userId);
  if (!conv) throw new AppError(404, '会话不存在');
}

/** 会话落库(成功后调用,避免重试产生重复消息);返回会话 ID */
function persistTurn(userId: number, body: z.infer<typeof aiChatSchema>, result: ChatResult): number {
  const now = fmtDateTime();
  let convId = body.conversationId ?? null;
  if (convId == null) {
    const firstUser = body.messages.find((m) => m.role === 'user');
    const info = db
      .prepare('INSERT INTO ai_conversations (user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(userId, (firstUser?.content ?? '新会话').slice(0, 24), now, now);
    convId = Number(info.lastInsertRowid);
  }
  const last = body.messages[body.messages.length - 1];
  const insertMsg = db.prepare(
    'INSERT INTO ai_messages (conversation_id, role, content, prompt_tokens, completion_tokens, total_tokens, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  if (last?.role === 'user') insertMsg.run(convId, 'user', last.content, null, null, null, now);
  insertMsg.run(
    convId,
    'assistant',
    result.reply,
    result.usage?.promptTokens ?? null,
    result.usage?.completionTokens ?? null,
    result.usage?.totalTokens ?? null,
    fmtDateTime(),
  );
  db.prepare('UPDATE ai_conversations SET updated_at = ? WHERE id = ?').run(fmtDateTime(), convId);
  return convId;
}

router.post('/chat', async (req, res) => {
  const body = aiChatSchema.parse(req.body);
  const user = req.user as ReqUser;
  if (body.conversationId != null) ownConversation(body.conversationId, user.id);
  const result = await aiChatCore(body.messages, user);
  const conversationId = persistTurn(user.id, body, result);
  res.json({ reply: result.reply, conversationId, openCase: result.openCase, pendingAction: result.pendingAction });
});

/** SSE 流式聊天:事件 data:{"type":"delta"|"done"|"error",...} */
router.post('/chat/stream', async (req, res) => {
  const body = aiChatSchema.parse(req.body);
  const user = req.user as ReqUser;
  if (body.conversationId != null) ownConversation(body.conversationId, user.id);

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const send = (obj: unknown) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
  try {
    const result = await aiChatCore(body.messages, user, (text) => send({ type: 'delta', text }));
    const conversationId = persistTurn(user.id, body, result);
    send({
      type: 'done',
      conversationId,
      openCase: result.openCase,
      pendingAction: result.pendingAction,
      usage: result.usage,
    });
  } catch (e) {
    send({ type: 'error', message: e instanceof Error ? e.message : 'AI 调用失败' });
  } finally {
    res.end();
  }
});

/** 我的会话列表 */
router.get('/conversations', (req, res) => {
  const user = req.user as ReqUser;
  const list = db
    .prepare(
      `SELECT c.id, c.title, c.updated_at,
         (SELECT COUNT(*) FROM ai_messages m WHERE m.conversation_id = c.id) AS message_count
       FROM ai_conversations c WHERE c.user_id = ?
       ORDER BY c.updated_at DESC, c.id DESC LIMIT 50`,
    )
    .all(user.id);
  res.json({ list });
});

/** 会话消息 */
router.get('/conversations/:id/messages', (req, res) => {
  const user = req.user as ReqUser;
  const id = z.coerce.number().int().positive().parse(req.params.id);
  ownConversation(id, user.id);
  const list = db
    .prepare('SELECT role, content, created_at FROM ai_messages WHERE conversation_id = ? ORDER BY id ASC')
    .all(id);
  res.json({ list });
});

/** 删除会话(连同消息) */
router.delete('/conversations/:id', (req, res) => {
  const user = req.user as ReqUser;
  const id = z.coerce.number().int().positive().parse(req.params.id);
  ownConversation(id, user.id);
  db.prepare('DELETE FROM ai_messages WHERE conversation_id = ?').run(id);
  db.prepare('DELETE FROM ai_conversations WHERE id = ?').run(id);
  res.json({ message: '会话已删除' });
});

router.post('/report-draft', async (req, res) => {
  const body = aiReportDraftSchema.parse(req.body);
  const draft = await aiReportDraft(body.caseId, body.section, body.keywords, body.images);
  res.json({ draft });
});

router.post('/diagnosis-draft', async (req, res) => {
  const body = aiDiagnosisDraftSchema.parse(req.body);
  const r = await aiDiagnosisDraft(
    body.caseId,
    { grossDescription: body.grossDescription, microscopicDescription: body.microscopicDescription },
    body.images,
  );
  res.json(r);
});

export default router;
