import { beforeAll, describe, expect, it } from 'vitest';
import './setup'; // 必须最先:设置临时 DATA_DIR

import { db } from '../src/db';
import { initDb } from '../src/db/init';
import { createCase, deleteCase, transitionCase } from '../src/services/caseService';
import {
  listReportDeliveries,
  listReportRecipients,
  sendReportDelivery,
  type SendReportPayload,
} from '../src/services/reportDeliveryService';
import type { ReqUser } from '../src/types';

const U = (username: string): ReqUser => {
  const row = db.prepare('SELECT id, username, name, role FROM users WHERE username = ?').get(username) as ReqUser;
  expect(row, `种子用户 ${username} 应存在`).toBeDefined();
  return row;
};

let tech: ReqUser;
let firstDoc: ReqUser;
let reviewer: ReqUser;
let admin: ReqUser;
let seq = 0;

beforeAll(() => {
  initDb();
  tech = U('tech1');
  firstDoc = U('patho1');
  reviewer = U('patho2');
  admin = U('admin');
});

function newCase(): number {
  seq += 1;
  return createCase(
    {
      newPatient: { name: `发送患者${Date.now() % 100000}${seq}`, gender: '男', age: 52, age_unit: '岁' },
      visitType: '住院',
      visitNo: `SD${Date.now() % 100000}${seq}`,
      department: '乳腺外科',
      submittingDoctor: '测试医生',
      specimenType: '常规石蜡',
      bodySite: '乳腺',
      specimenCount: 1,
      clinicalDiagnosis: '乳腺肿块',
    },
    tech,
  ).caseRow.id;
}

function issuedCase(): number {
  const id = newCase();
  transitionCase(id, 'sample', '', undefined, tech);
  transitionCase(id, 'prepare', '', undefined, tech);
  transitionCase(id, 'submit-diagnosis', '', { diagnosis: '（乳腺）良性病变', diagnosisCategory: '良性' }, firstDoc);
  transitionCase(id, 'approve', '', undefined, reviewer);
  return id;
}

const payload = (ids: number[]): SendReportPayload => ({ recipientUserIds: ids, message: '请查阅报告。' });

describe('报告站内投递与留痕', () => {
  it('在职用户通讯录可查询，且包含种子用户', () => {
    const { list } = listReportRecipients();
    expect(list.some((u) => u.username === 'tech1')).toBe(true);
    expect(list.every((u) => typeof u.id === 'number' && u.name && u.role)).toBe(true);
  });

  it('未签发病例不能发送', async () => {
    const id = newCase();
    await expect(sendReportDelivery(id, payload([tech.id]), reviewer)).rejects.toMatchObject({ status: 409 });
  });

  it('技师和初检医师不能发送已签发报告', async () => {
    const id = issuedCase();
    await expect(sendReportDelivery(id, payload([tech.id]), tech)).rejects.toMatchObject({ status: 403 });
    await expect(sendReportDelivery(id, payload([tech.id]), firstDoc)).rejects.toMatchObject({ status: 403 });
  });

  it('未选择收件人或收件人不存在时返回 400', async () => {
    const id = issuedCase();
    await expect(sendReportDelivery(id, payload([]), reviewer)).rejects.toMatchObject({ status: 400 });
    await expect(sendReportDelivery(id, payload([999_999]), reviewer)).rejects.toMatchObject({ status: 400 });
  });

  it('发送后每个收件人各有一条 sent 记录，并收到直达报告页的站内通知', async () => {
    const id = issuedCase();
    const r = await sendReportDelivery(id, payload([tech.id, firstDoc.id, tech.id]), reviewer);

    expect(r.list).toHaveLength(2);
    for (const item of r.list) {
      expect(item).toMatchObject({ case_id: id, channel: 'inapp', status: 'sent', operator_name: reviewer.name });
      expect(item.recipient_user_id).toBeTruthy();
    }
    expect(listReportDeliveries(id).list).toHaveLength(2);

    const notices = db
      .prepare("SELECT user_id, case_id, link, title FROM messages WHERE case_id = ? AND title LIKE '报告已送达%'")
      .all(id) as Array<{ user_id: number; case_id: number; link: string; title: string }>;
    expect(notices.map((n) => n.user_id).sort()).toEqual([tech.id, firstDoc.id].sort());
    for (const n of notices) {
      expect(n).toMatchObject({ case_id: id, link: `/print/${id}` });
      expect(n.title).toContain('报告已送达');
    }
  });

  it('删除病例时级联清理发送记录', async () => {
    const id = issuedCase();
    await sendReportDelivery(id, payload([tech.id]), reviewer);
    expect(listReportDeliveries(id).list).toHaveLength(1);

    deleteCase(id, admin, '清理发送记录测试');

    const n = db.prepare('SELECT COUNT(*) AS n FROM report_deliveries WHERE case_id = ?').get(id) as { n: number };
    expect(n.n).toBe(0);
  });
});