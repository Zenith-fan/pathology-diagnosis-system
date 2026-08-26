import { beforeAll, describe, expect, it } from 'vitest';
import './setup'; // 必须最先:设置临时 DATA_DIR
import { db } from '../src/db';
import { initDb } from '../src/db/init';
import { createCase, deleteCase } from '../src/services/caseService';
import { createPatient, deletePatient } from '../src/services/patientService';
import type { ReqUser } from '../src/types';

/** deletePatient 的权限与送检记录守卫(种子库上的端到端) */

let tech: ReqUser;
let admin: ReqUser;

beforeAll(() => {
  initDb();
  const U = (username: string): ReqUser => {
    const row = db.prepare('SELECT id, username, name, role FROM users WHERE username = ?').get(username) as ReqUser;
    expect(row, `种子用户 ${username} 应存在`).toBeDefined();
    return row;
  };
  tech = U('tech1');
  admin = U('admin');
});

function newPatient(): number {
  return createPatient({ name: `删患${Date.now() % 100000}`, gender: '女', age: 40 }).id;
}

describe('deletePatient 删除患者', () => {
  it('非管理员被拒', () => {
    const id = newPatient();
    expect(() => deletePatient(id, tech)).toThrowError(/仅管理员/);
  });

  it('有送检记录的患者拒绝删除(409),病例删除后可删', () => {
    const pid = newPatient();
    const detail = createCase(
      {
        patientId: pid,
        visitType: '门诊',
        visitNo: `PD${Date.now() % 1000000}`,
        department: '测试科',
        submittingDoctor: '测试医生',
        specimenType: '常规石蜡',
        bodySite: '皮肤',
        specimenCount: 1,
      },
      tech,
    );
    expect(() => deletePatient(pid, admin)).toThrowError(/送检记录/);
    deleteCase(detail.caseRow.id, admin, '清理测试数据');
    expect(() => deletePatient(pid, admin)).not.toThrow();
    expect(db.prepare('SELECT id FROM patients WHERE id = ?').get(pid)).toBeUndefined();
  });

  it('删除不存在的患者返回 404', () => {
    expect(() => deletePatient(999999, admin)).toThrowError(/不存在/);
  });
});
