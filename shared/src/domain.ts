/**
 * 前后端共享领域包:枚举、状态机、公共 DTO 的唯一真源。
 * server 经 src/domain/enums.ts 再导出;web 经 constants.ts 再导出(向后兼容既有引用)。
 */

export const STATUSES = ['待取材', '待制片', '待初诊', '待审核', '已签发', '已作废'] as const;
export type Status = (typeof STATUSES)[number];

export const SPECIMEN_TYPES = ['常规石蜡', '冰冻切片', '细胞学', '免疫组化'] as const;
export type SpecimenType = (typeof SPECIMEN_TYPES)[number];

export const DIAGNOSIS_CATEGORIES = ['恶性', '良性', '交界性', '炎症', '其他'] as const;
export type DiagnosisCategory = (typeof DIAGNOSIS_CATEGORIES)[number];

export const ROLES = ['技师', '初检医师', '审核医师', '管理员'] as const;
export type Role = (typeof ROLES)[number];

/** 注册即生效的角色;管理员也可自助注册,但需现有管理员审核通过后方可登录(见 userService) */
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

/** 声明式状态机:后端强校验的唯一真源,前端同构引用用于按钮显隐 */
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

/** 当前状态 × 当前角色 可执行的动作 */
export function allowedActions(status: Status, role: Role): TransitionRule[] {
  if (!status) return [];
  return TRANSITIONS.filter((t) => t.from === status && t.roles.includes(role));
}

/** 各状态下有权编辑报告的角色(提交初诊/审核时可随流转一并修改) */
export const REPORT_EDITABLE: Record<Status, readonly Role[]> = {
  待取材: [],
  待制片: [],
  待初诊: ['初检医师', '管理员'],
  待审核: ['初检医师', '审核医师', '管理员'],
  已签发: [],
  已作废: [],
};

export function canEditReport(status: Status, role: Role): boolean {
  return REPORT_EDITABLE[status]?.includes(role) ?? false;
}

/* ---------------- 公共 DTO 类型 ---------------- */

export interface User {
  id: number;
  username: string;
  name: string;
  role: Role;
}

export interface CaseEvent {
  id: number;
  case_id: number;
  action: string;
  from_status: string | null;
  to_status: string;
  operator_name: string;
  operator_role: string;
  remark: string;
  created_at: string;
}

export interface Patient {
  id: number;
  name: string;
  gender: string;
  age: number;
  age_unit: string;
  created_at?: string;
  case_count?: number;
  last_received_at?: string | null;
}

export interface PageResult<T> {
  list: T[];
  total: number;
}


/* ---------------- AI 图像模型适用范围与报告发送 ---------------- */

export const AI_IMAGE_MODEL_TASK = 'breast_histology_binary';
export const AI_IMAGE_MODEL_SCOPE = '乳腺 H&E 良恶性二分类';

/** 仅依据取材部位与标本类型判断是否属于当前 AI 模型适用范围。 */
export function isBreastHistologyCase(bodySite: string, specimenType: string): boolean {
  const site = String(bodySite ?? '').trim();
  const type = String(specimenType ?? '').trim();
  const isBreastSite = /乳腺|乳房|breast|(?:左|右|双|双侧)乳/i.test(site);
  const isHistologyType = type === '常规石蜡' || type === '冰冻切片';
  return isBreastSite && isHistologyType;
}

/** 站内报告投递状态：sent 已送达对方消息中心 / failed 发送失败 */
export type ReportDeliveryStatus = 'sent' | 'failed';

export interface ReportDelivery {
  id: number;
  case_id: number;
  recipient: string;
  /** 收件人用户 id（站内投递目标；历史邮件记录可能为空） */
  recipient_user_id?: number | null;
  subject: string;
  message: string;
  channel: string;
  status: ReportDeliveryStatus;
  error_message: string;
  operator_id: number;
  operator_name: string;
  created_at: string;
}

export interface AutoReportDraftResult {
  grossDescription: string;
  microscopicDescription: string;
  diagnosis: string;
  remarks: string;
  diagnosisCategory: DiagnosisCategory | null;
  source: 'ai' | 'template';
  notice?: string;
}
