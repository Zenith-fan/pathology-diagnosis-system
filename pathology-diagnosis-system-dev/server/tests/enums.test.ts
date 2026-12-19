import { describe, expect, it } from 'vitest';
import {
  ACTIONS,
  ROLES,
  STATUSES,
  TRANSITIONS,
  allowedActions,
  canEditReport,
  findTransition,
} from '../src/domain/enums';

/** 状态机不变量:这是系统权限与流转的安全核心,任何改动都不应破坏以下性质 */
describe('TRANSITIONS 状态机不变量', () => {
  it('无重复 (from, action) 组合', () => {
    const keys = TRANSITIONS.map((t) => `${t.from}|${t.action}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('from/to 均为合法状态,action 均为合法动作', () => {
    for (const t of TRANSITIONS) {
      expect(STATUSES).toContain(t.from);
      expect(STATUSES).toContain(t.to);
      expect(ACTIONS).toContain(t.action);
    }
  });

  it('正向流转构成完整工作流:待取材→…→已签发', () => {
    let cur = '待取材' as const;
    const path: string[] = ['待取材'];
    for (const action of ['sample', 'prepare', 'submit-diagnosis', 'approve'] as const) {
      const t = findTransition(cur, action);
      expect(t, `${cur} --${action}--> 应存在`).toBeDefined();
      cur = t!.to;
      path.push(cur);
    }
    expect(path).toEqual(['待取材', '待制片', '待初诊', '待审核', '已签发']);
  });

  it('requireRemark 仅出现在 reject/void', () => {
    for (const t of TRANSITIONS) {
      if (t.requireRemark) expect(['reject', 'void']).toContain(t.action);
      else expect(['reject', 'void']).not.toContain(t.action);
    }
  });

  it('全部角色均可触达:每个未终态都有可执行的 void 规则', () => {
    for (const from of ['待取材', '待制片', '待初诊', '待审核'] as const) {
      const v = findTransition(from, 'void');
      expect(v, `${from} 应可作废`).toBeDefined();
      expect(v!.roles).toEqual([...ROLES]);
    }
    // 已签发仅管理员可作废
    const signedVoid = findTransition('已签发', 'void');
    expect(signedVoid!.roles).toEqual(['管理员']);
    // 已作废是终态,无任何出边
    expect(TRANSITIONS.filter((t) => t.from === '已作废')).toHaveLength(0);
  });

  it('allowedActions 按角色过滤', () => {
    expect(allowedActions('待取材', '技师').map((t) => t.action)).toEqual(['sample', 'void']);
    expect(allowedActions('待取材', '初检医师').map((t) => t.action)).toEqual(['void']);
    expect(allowedActions('待审核', '审核医师').map((t) => t.action)).toEqual(['approve', 'reject', 'void']);
    expect(allowedActions('已签发', '技师')).toHaveLength(0);
  });

  it('canEditReport 权限矩阵', () => {
    expect(canEditReport('待初诊', '初检医师')).toBe(true);
    expect(canEditReport('待初诊', '技师')).toBe(false);
    expect(canEditReport('待审核', '审核医师')).toBe(true);
    expect(canEditReport('已签发', '管理员')).toBe(false);
    expect(canEditReport('待取材', '管理员')).toBe(false);
  });
});
