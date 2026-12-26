import { beforeAll, describe, expect, it } from 'vitest';
import './setup'; // 必须最先:设置临时 DATA_DIR
import { db } from '../src/db';
import { initDb } from '../src/db/init';
import { createCase, deleteCase, transitionCase } from '../src/services/caseService';
import type { ReqUser } from '../src/types';

/** 核心:transitionCase 的状态/角色/必填项校验(种子库上的端到端流转) */

const U = (username: string, role: ReqUser['role']): ReqUser => {
  const row = db.prepare('SELECT id, username, name, role FROM users WHERE username = ?').get(username) as {
    id: number;
    username: string;
    name: string;
    role: ReqUser['role'];
  };
  expect(row, `种子用户 ${username} 应存在`).toBeDefined();
  return { ...row, role: role ?? row.role };
};

let tech: ReqUser;
let firstDoc: ReqUser;
let reviewer: ReqUser;
let admin: ReqUser;
let caseId: number;

beforeAll(() => {
  initDb(); // 空临时库 → 建表+种子
  tech = U('tech1', '技师');
  firstDoc = U('patho1', '初检医师');
  reviewer = U('patho2', '审核医师');
  admin = U('admin', '管理员');
});

function newCase(): number {
  const detail = createCase(
    {
      newPatient: { name: `测试患者${Date.now() % 100000}`, gender: '男', age: 50, age_unit: '岁' },
      visitType: '住院',
      visitNo: `T${Date.now() % 1000000}`,
      department: '检验科',
      submittingDoctor: '测试医生',
      specimenType: '常规石蜡',
      bodySite: '测试部位',
      specimenCount: 1,
      clinicalDiagnosis: '测试',
    },
    tech,
  );
  return detail.caseRow.id;
}

describe('transitionCase 状态机与权限', () => {
  it('非法状态流转被拒(待取材不能直接制片)', () => {
    const id = newCase();
    expect(() => transitionCase(id, 'prepare', '', undefined, tech)).toThrowError(/不允许/);
  });

  it('角色越权被拒(初检医师不能取材)', () => {
    const id = newCase();
    expect(() => transitionCase(id, 'sample', '', undefined, firstDoc)).toThrowError(/需要角色/);
  });

  it('完整正向流转:取材→制片→提交初诊→审核签发(含双签记录)', () => {
    caseId = newCase();
    transitionCase(caseId, 'sample', '', undefined, tech);
    transitionCase(caseId, 'prepare', '', undefined, tech);
    // 未填诊断不能提交
    expect(() => transitionCase(caseId, 'submit-diagnosis', '', undefined, firstDoc)).toThrowError(/病理诊断/);
    transitionCase(
      caseId,
      'submit-diagnosis',
      '',
      { diagnosis: '(测试)良性病变', diagnosisCategory: '良性' },
      firstDoc,
    );
    transitionCase(caseId, 'approve', '', undefined, reviewer);
    const rep = db.prepare('SELECT * FROM reports WHERE case_id = ?').get(caseId) as {
      preliminary_by_name: string;
      reviewed_by_name: string;
      issued_at: string;
    };
    expect(rep.preliminary_by_name).toBe('陈初检');
    expect(rep.reviewed_by_name).toBe('林审核');
    expect(rep.issued_at).toBeTruthy();
  });

  it('退回必须填原因,退回后回到待初诊', () => {
    const id = newCase();
    transitionCase(id, 'sample', '', undefined, tech);
    transitionCase(id, 'prepare', '', undefined, tech);
    transitionCase(id, 'submit-diagnosis', '', { diagnosis: 'X', diagnosisCategory: '其他' }, firstDoc);
    expect(() => transitionCase(id, 'reject', '', undefined, reviewer)).toThrowError(/原因/);
    const d = transitionCase(id, 'reject', '表述需补充', undefined, reviewer);
    expect(d.caseRow.status).toBe('待初诊');
  });

  it('作废必须填原因;已签发仅管理员可作废', () => {
    const id = newCase();
    expect(() => transitionCase(id, 'void', '', undefined, tech)).toThrowError(/原因/);
    transitionCase(id, 'void', '标本不符', undefined, tech);
    expect(db.prepare('SELECT status FROM cases WHERE id = ?').get(id)).toMatchObject({ status: '已作废' });

    // caseId 处于已签发:技师/审核医师作废被拒,管理员可以
    expect(() => transitionCase(caseId, 'void', '试试', undefined, tech)).toThrowError(/需要角色/);
    expect(() => transitionCase(caseId, 'void', '试试', undefined, reviewer)).toThrowError(/需要角色/);
    transitionCase(caseId, 'void', '签发后发现信息有误', undefined, admin);
    expect(db.prepare('SELECT status FROM cases WHERE id = ?').get(caseId)).toMatchObject({ status: '已作废' });
  });

  it('已作废是终态,不可再操作', () => {
    const id = newCase();
    transitionCase(id, 'void', '作废', undefined, tech);
    expect(() => transitionCase(id, 'sample', '', undefined, tech)).toThrowError(/不允许/);
  });

  it('事件审计链完整(每步流转都有 case_events 记录)', () => {
    const events = db
      .prepare('SELECT action, operator_name, from_status, to_status FROM case_events WHERE case_id = ? ORDER BY id')
      .all(caseId) as Array<{ action: string; operator_name: string; from_status: string | null; to_status: string }>;
    const actions = events.map((e) => e.action);
    expect(actions).toEqual(['register', 'sample', 'prepare', 'submit-diagnosis', 'approve', 'void']);
    expect(events.at(-1)).toMatchObject({ to_status: '已作废', operator_name: '管理员' });
  });
});

describe('deleteCase 删除病例', () => {
  it('非管理员被拒(技师/医师均无权)', () => {
    const id = newCase();
    expect(() => deleteCase(id, tech)).toThrowError(/仅管理员/);
    expect(() => deleteCase(id, reviewer)).toThrowError(/仅管理员/);
  });

  it('管理员删除:病例与全部关联数据级联清空,患者档案保留', () => {
    const id = newCase();
    transitionCase(id, 'sample', '', undefined, tech);
    const patientId = (db.prepare('SELECT patient_id FROM cases WHERE id = ?').get(id) as { patient_id: number }).patient_id;
    // 关联数据应存在
    expect(db.prepare('SELECT COUNT(*) AS n FROM reports WHERE case_id = ?').get(id)).toMatchObject({ n: 1 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM specimens WHERE case_id = ?').get(id)).toMatchObject({ n: 1 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM case_events WHERE case_id = ?').get(id)).toMatchObject({ n: 2 });

    deleteCase(id, admin, '登记错误');

    // 病例与关联数据全部清空
    for (const t of ['cases', 'reports', 'case_events', 'specimens', 'ihc_results', 'report_versions', 'report_deliveries']) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE ${t === 'cases' ? 'id' : 'case_id'} = ?`).get(id)).toMatchObject({ n: 0 });
    }
    expect(db.prepare('SELECT COUNT(*) AS n FROM messages WHERE case_id = ?').get(id)).toMatchObject({ n: 0 });
    // 患者档案保留
    expect(db.prepare('SELECT id FROM patients WHERE id = ?').get(patientId)).toBeDefined();
  });

  it('删除不存在的病例返回 404', () => {
    expect(() => deleteCase(999999, admin)).toThrowError(/不存在/);
  });
});
