// 枚举与状态机的唯一真源在 shared/src/domain(前后端共享),此处再导出保持既有引用稳定
export {
  STATUSES,
  SPECIMEN_TYPES,
  DIAGNOSIS_CATEGORIES,
  SELF_REGISTER_ROLES,
  VISIT_TYPES,
  AGE_UNITS,
  TRANSITIONS,
  allowedActions,
  canEditReport,
} from '@shared/domain';

import type { Action, DiagnosisCategory, Role, SpecimenType, Status } from '@shared/domain';

export const STATUS_COLOR: Record<Status, string> = {
  待取材: 'gold',
  待制片: 'cyan',
  待初诊: 'geekblue',
  待审核: 'orange',
  已签发: 'green',
  已作废: 'default',
};

export const CATEGORY_COLOR: Record<DiagnosisCategory, string> = {
  恶性: 'red',
  良性: 'green',
  交界性: 'orange',
  炎症: 'blue',
  其他: 'default',
};

/** 标本类型 → 图表固定分类色（不随筛选重着色） */
export const SPECIMEN_COLOR: Record<SpecimenType, string> = {
  常规石蜡: '#2a78d6',
  冰冻切片: '#eb6834',
  细胞学: '#1baf7a',
  免疫组化: '#eda100',
};

export const ACTION_LABEL: Record<Action, string> = {
  sample: '完成取材',
  prepare: '完成制片',
  'submit-diagnosis': '提交初诊',
  approve: '审核签发',
  reject: '退回初检',
  void: '作废',
};

export const ACTION_DANGER: Action[] = ['reject', 'void'];

/** 事件类型 → 时间线颜色（病例详情/个人中心共用） */
export const EVENT_COLOR: Record<string, string> = {
  register: 'blue',
  sample: 'cyan',
  prepare: 'geekblue',
  'submit-diagnosis': 'purple',
  'report-save': 'gray',
  approve: 'green',
  reject: 'red',
  void: 'red',
};

/** 角色 → 标签色（顶栏/个人中心共用） */
export const ROLE_COLOR: Record<string, string> = {
  技师: 'cyan',
  初检医师: 'geekblue',
  审核医师: 'orange',
  管理员: 'purple',
};

export const EVENT_LABEL: Record<string, string> = {
  register: '登记送检',
  sample: '取材',
  prepare: '制片',
  'submit-diagnosis': '提交初诊',
  approve: '审核签发',
  reject: '退回',
  void: '作废',
  'report-save': '保存报告草稿',
};

/** 角色对应的待办状态（工作台"我的待办"） */
export const ROLE_PENDING: Record<Role, Status[]> = {
  技师: ['待取材', '待制片'],
  初检医师: ['待初诊'],
  审核医师: ['待审核'],
  管理员: ['待取材', '待制片', '待初诊', '待审核'],
};

export function ageText(age: number, unit: string): string {
  return `${age}${unit}`;
}
