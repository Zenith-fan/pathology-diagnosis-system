import type { Action, DiagnosisCategory, Role, SpecimenType, Status } from './types';

export const STATUSES: Status[] = ['待取材', '待制片', '待初诊', '待审核', '已签发', '已作废'];
export const SPECIMEN_TYPES: SpecimenType[] = ['常规石蜡', '冰冻切片', '细胞学', '免疫组化'];
export const DIAGNOSIS_CATEGORIES: DiagnosisCategory[] = ['恶性', '良性', '交界性', '炎症', '其他'];
/** 与 server domain/enums.ts 同构：可自助注册的角色（全部角色，含管理员） */
export const SELF_REGISTER_ROLES: Role[] = ['技师', '初检医师', '审核医师', '管理员'];
export const VISIT_TYPES = ['住院', '门诊'] as const;
export const AGE_UNITS = ['岁', '月', '天'] as const;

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

export interface TransitionRule {
  from: Status;
  action: Action;
  to: Status;
  roles: Role[];
  requireRemark: boolean;
}

/** 与 server domain/enums.ts 同构：前端按钮显隐的依据（后端仍强校验） */
export const TRANSITIONS: TransitionRule[] = [
  { from: '待取材', action: 'sample', to: '待制片', roles: ['技师', '管理员'], requireRemark: false },
  { from: '待制片', action: 'prepare', to: '待初诊', roles: ['技师', '管理员'], requireRemark: false },
  { from: '待初诊', action: 'submit-diagnosis', to: '待审核', roles: ['初检医师', '管理员'], requireRemark: false },
  { from: '待审核', action: 'approve', to: '已签发', roles: ['审核医师', '管理员'], requireRemark: false },
  { from: '待审核', action: 'reject', to: '待初诊', roles: ['审核医师', '管理员'], requireRemark: true },
  { from: '待取材', action: 'void', to: '已作废', roles: ['技师', '初检医师', '审核医师', '管理员'], requireRemark: true },
  { from: '待制片', action: 'void', to: '已作废', roles: ['技师', '初检医师', '审核医师', '管理员'], requireRemark: true },
  { from: '待初诊', action: 'void', to: '已作废', roles: ['技师', '初检医师', '审核医师', '管理员'], requireRemark: true },
  { from: '待审核', action: 'void', to: '已作废', roles: ['技师', '初检医师', '审核医师', '管理员'], requireRemark: true },
  { from: '已签发', action: 'void', to: '已作废', roles: ['管理员'], requireRemark: true },
];

/** 当前状态 × 当前角色 可执行的动作 */
export function allowedActions(status: Status, role: Role): TransitionRule[] {
  if (!status) return [];
  return TRANSITIONS.filter((t) => t.from === status && t.roles.includes(role));
}

export function canEditReport(status: Status, role: Role): boolean {
  if (status === '待初诊') return role === '初检医师' || role === '管理员';
  if (status === '待审核') return role === '初检医师' || role === '审核医师' || role === '管理员';
  return false;
}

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
