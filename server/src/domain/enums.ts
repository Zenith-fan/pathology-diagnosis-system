export const STATUSES = ['待取材', '待制片', '待初诊', '待审核', '已签发', '已作废'] as const;
export type Status = (typeof STATUSES)[number];

export const SPECIMEN_TYPES = ['常规石蜡', '冰冻切片', '细胞学', '免疫组化'] as const;
export type SpecimenType = (typeof SPECIMEN_TYPES)[number];

export const DIAGNOSIS_CATEGORIES = ['恶性', '良性', '交界性', '炎症', '其他'] as const;
export type DiagnosisCategory = (typeof DIAGNOSIS_CATEGORIES)[number];

export const ROLES = ['技师', '初检医师', '审核医师', '管理员'] as const;
export type Role = (typeof ROLES)[number];

/** 可自助注册的角色（管理员不可自助注册，由系统预置或现有管理员创建） */
export const SELF_REGISTER_ROLES = ['技师', '初检医师', '审核医师'] as const;

export const ACTIONS = ['sample', 'prepare', 'submit-diagnosis', 'approve', 'reject', 'void'] as const;
export type Action = (typeof ACTIONS)[number];

export const VISIT_TYPES = ['住院', '门诊'] as const;
export const AGE_UNITS = ['岁', '月', '天'] as const;
export const GENDERS = ['男', '女'] as const;

export interface TransitionRule {
  from: Status;
  action: Action;
  to: Status;
  roles: readonly Role[];
  requireRemark: boolean;
}

/** 声明式状态机：后端强校验的唯一真源，前端同构复制用于按钮显隐 */
export const TRANSITIONS: readonly TransitionRule[] = [
  { from: '待取材', action: 'sample', to: '待制片', roles: ['技师', '管理员'], requireRemark: false },
  { from: '待制片', action: 'prepare', to: '待初诊', roles: ['技师', '管理员'], requireRemark: false },
  { from: '待初诊', action: 'submit-diagnosis', to: '待审核', roles: ['初检医师', '管理员'], requireRemark: false },
  { from: '待审核', action: 'approve', to: '已签发', roles: ['审核医师', '管理员'], requireRemark: false },
  { from: '待审核', action: 'reject', to: '待初诊', roles: ['审核医师', '管理员'], requireRemark: true },
  { from: '待取材', action: 'void', to: '已作废', roles: ROLES, requireRemark: true },
  { from: '待制片', action: 'void', to: '已作废', roles: ROLES, requireRemark: true },
  { from: '待初诊', action: 'void', to: '已作废', roles: ROLES, requireRemark: true },
  { from: '待审核', action: 'void', to: '已作废', roles: ROLES, requireRemark: true },
  { from: '已签发', action: 'void', to: '已作废', roles: ['管理员'], requireRemark: true },
];

export function findTransition(from: Status, action: Action): TransitionRule | undefined {
  return TRANSITIONS.find((t) => t.from === from && t.action === action);
}
