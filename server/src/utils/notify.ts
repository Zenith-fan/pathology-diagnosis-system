import { db } from '../db';
import { fmtDateTime } from './datetime';

/** 流转后向下一状态的责任角色群发站内通知(角色→待办状态的反查) */
export function notifyStatusChange(caseId: number, pathologyNo: string, status: string, patientName: string): void {
  const ROLE_TARGETS: Record<string, string[]> = {
    待取材: ['技师'],
    待制片: ['技师'],
    待初诊: ['初检医师'],
    待审核: ['审核医师'],
  };
  const roles = ROLE_TARGETS[status];
  if (!roles) return;
  const users = db
    .prepare(`SELECT id FROM users WHERE role IN (${roles.map(() => '?').join(',')})`)
    .all(...roles) as Array<{ id: number }>;
  const insert = db.prepare(
    'INSERT INTO messages (user_id, title, content, case_id, is_read, created_at) VALUES (?, ?, ?, ?, 0, ?)',
  );
  const now = fmtDateTime();
  for (const u of users) {
    insert.run(
      u.id,
      `${pathologyNo} 进入「${status}」`,
      `患者 ${patientName} 的标本 ${pathologyNo} 已到达「${status}」状态,待您处理。`,
      caseId,
      now,
    );
  }
}
