import { db } from '../db';
import { AppError } from '../middleware/error';
import type { ReqUser } from '../types';
import type { ReportDelivery } from '../domain/enums';
import { fmtDateTime } from '../utils/datetime';
import { logger } from '../utils/logger';
import { sendNotice } from '../utils/notify';

const SENDER_ROLES: ReadonlySet<string> = new Set(['审核医师', '管理员']);

interface CaseRow {
  id: number;
  pathology_no: string;
  status: string;
  patient_name: string;
}

export interface ReportRecipient {
  id: number;
  username: string;
  name: string;
  role: string;
}

export interface SendReportPayload {
  /** 站内收件人用户 id 列表（可一次发给多人） */
  recipientUserIds: number[];
  /** 附言（可选），会出现在对方的站内通知里 */
  message?: string;
}

function mustCase(caseId: number): CaseRow {
  const row = db
    .prepare(
      `SELECT c.id, c.pathology_no, c.status, p.name AS patient_name
       FROM cases c JOIN patients p ON p.id = c.patient_id WHERE c.id = ?`,
    )
    .get(caseId) as CaseRow | undefined;
  if (!row) throw new AppError(404, '病例不存在');
  return row;
}

/** 可接收站内报告的在职用户（报告投递选择收件人用） */
export function listReportRecipients(): { list: ReportRecipient[] } {
  const list = db
    .prepare("SELECT id, username, name, role FROM users WHERE status = 'active' ORDER BY id")
    .all() as ReportRecipient[];
  return { list };
}

export function listReportDeliveries(caseId: number): { list: ReportDelivery[] } {
  mustCase(caseId);
  const list = db
    .prepare('SELECT * FROM report_deliveries WHERE case_id = ? ORDER BY created_at DESC, id DESC')
    .all(caseId) as ReportDelivery[];
  return { list };
}

function mustRecipients(ids: number[]): ReportRecipient[] {
  const unique = [...new Set(ids)];
  if (unique.length === 0) throw new AppError(400, '请选择至少一位收件人');
  const rows = db
    .prepare(
      `SELECT id, username, name, role FROM users
       WHERE status = 'active' AND id IN (${unique.map(() => '?').join(',')})`,
    )
    .all(...unique) as ReportRecipient[];
  if (rows.length !== unique.length) throw new AppError(400, '收件人不存在或账号未激活');
  return rows;
}

/**
 * 站内投递已签发报告：收件人在右上角「消息通知」中收到提醒，
 * 点开即可查看报告（打印页可直接打印或导出 PDF）。不依赖邮箱/SMTP。
 */
export async function sendReportDelivery(
  caseId: number,
  input: SendReportPayload,
  user: ReqUser,
): Promise<{ list: ReportDelivery[] }> {
  if (!SENDER_ROLES.has(user.role)) {
    throw new AppError(403, '仅审核医师或管理员可发送报告');
  }
  const caseRow = mustCase(caseId);
  if (caseRow.status !== '已签发') {
    throw new AppError(409, '报告签发后才能发送');
  }
  const recipients = mustRecipients(input.recipientUserIds ?? []);
  const subject = `病理报告已签发 · ${caseRow.pathology_no}`;
  const message = (
    input.message?.trim() ||
    `患者 ${caseRow.patient_name} 的病理报告（${caseRow.pathology_no}）已签发，请点击查看报告（可打印或导出 PDF）。`
  ).slice(0, 4000);
  const now = fmtDateTime();

  const insert = db.prepare(
    `INSERT INTO report_deliveries
     (case_id, recipient, recipient_user_id, subject, message, channel, status, error_message, operator_id, operator_name, created_at)
     VALUES (?, ?, ?, ?, ?, 'inapp', 'sent', '', ?, ?, ?)`,
  );
  const list: ReportDelivery[] = [];
  db.transaction(() => {
    for (const r of recipients) {
      const info = insert.run(
        caseId,
        `${r.name}（${r.username}）`,
        r.id,
        subject,
        message,
        user.id,
        user.name,
        now,
      );
      list.push(
        db.prepare('SELECT * FROM report_deliveries WHERE id = ?').get(Number(info.lastInsertRowid)) as ReportDelivery,
      );
    }
  })();

  // 逐个收件人推送站内通知，点击直达报告打印/导出 PDF 页面
  for (const r of recipients) {
    sendNotice([r.id], `报告已送达 · ${caseRow.pathology_no}`, message, `/print/${caseId}`, caseId);
  }
  logger.info(
    { caseId, pathologyNo: caseRow.pathology_no, recipients: recipients.map((r) => r.username), by: user.username },
    '报告已站内投递',
  );
  return { list };
}
