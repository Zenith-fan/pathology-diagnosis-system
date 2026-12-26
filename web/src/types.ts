// 领域类型唯一真源在 shared/src/domain(前后端共享),此处再导出保持引用稳定
export type { Role, Status, SpecimenType, DiagnosisCategory, Action } from '@shared/domain';
export type {
  User,
  Patient,
  CaseEvent,
  PageResult,
  ReportDelivery,
  ReportDeliveryStatus,
  AutoReportDraftResult,
} from '@shared/domain';

import type { DiagnosisCategory, SpecimenType, Status, Role, CaseEvent, User } from '@shared/domain';

export interface MeUser extends User {
  gender: '男' | '女' | null;
  bio: string;
  avatar: string | null;
  phone: string | null;
  email: string | null;
  created_at: string;
}

export interface CaseRow {
  id: number;
  pathology_no: string;
  visit_type: string;
  visit_no: string;
  department: string;
  submitting_doctor: string;
  specimen_type: SpecimenType;
  body_site: string;
  specimen_count: number;
  clinical_diagnosis: string;
  status: Status;
  received_at: string;
  created_at: string;
  updated_at: string;
  patient_name: string;
  patient_gender: string;
  patient_age: number;
  patient_age_unit: string;
  patient_id: number;
  /** 作废信息（作废病例列表用） */
  voided_by?: string | null;
  voided_at?: string | null;
  void_remark?: string | null;
}

export interface Report {
  id: number;
  case_id: number;
  gross_description: string;
  microscopic_description: string;
  diagnosis: string;
  remarks: string;
  diagnosis_category: DiagnosisCategory | null;
  gross_images: string[];
  micro_images: string[];
  preliminary_by_name: string;
  preliminary_at: string | null;
  reviewed_by_name: string;
  reviewed_at: string | null;
  issued_at: string | null;
}

export interface CaseDetail {
  caseRow: CaseRow;
  report: Report;
  events: CaseEvent[];
}

/* ---------------- AI 图像辅助诊断（model-service /api/v1 契约） ---------------- */

export type AiImageReviewStatus = 'pending' | 'accepted' | 'rejected';

export interface AiImageScore {
  label: 'benign' | 'malignant';
  display: string;
  category: string;
  probability: number;
}

export interface AiImageResult {
  id: number;
  case_id: number;
  image_path: string;
  image_content_type: string;
  image_size_bytes: number;
  image_width: number | null;
  image_height: number | null;
  image_sha256: string;
  request_id: string;
  inference_id: string;
  model: {
    name: string;
    version: string;
    backend: string;
    task: string;
    labelset_version: string;
  };
  primary_label: 'benign' | 'malignant';
  primary_display: string;
  category: string;
  confidence: number;
  scores: AiImageScore[];
  summary: string;
  warnings: string[];
  disclaimer: string;
  latency_ms: number | null;
  operator_id: number;
  operator_name: string;
  review_status: AiImageReviewStatus;
  reviewed_by_id: number | null;
  reviewed_by_name: string;
  reviewed_at: string | null;
  review_remark: string;
  created_at: string;
}

export interface AiImageStatus {
  configured: boolean;
  reachable: boolean;
  ready: boolean;
  backend: string | null;
  reason: string | null;
  model: {
    name: string;
    version: string;
    backend: string;
    status?: string;
    task: string;
    labelset_version: string;
  } | null;
  labels: Array<{ label: 'benign' | 'malignant'; display: string; category: string }>;
  input: {
    scope: string;
    content_types: string[];
    max_size_bytes: number;
    max_pixels: number;
    min_dimension: number;
  } | null;
  disclaimer: string | null;
  checked_at: string;
}

/** 首页最近 AI 分析：附带病例号与患者姓名 */
export interface RecentAiImageResult extends AiImageResult {
  pathology_no: string;
  patient_name: string;
}

export interface PatientCaseItem {
  id: number;
  pathology_no: string;
  specimen_type: SpecimenType;
  status: Status;
  received_at: string;
  diagnosis: string;
}

export interface NameValue {
  name: string;
  value: number;
}

export interface DashboardData {
  overview: {
    totalCases: number;
    thisMonth: number;
    signed: number;
    malignantRatio: number;
    pending: Record<string, number>;
  };
  monthly: Array<Record<string, string | number>>;
  bySpecimenType: NameValue[];
  byStatus: NameValue[];
  byCategory: NameValue[];
}

export interface Meta {
  statuses: Status[];
  specimenTypes: SpecimenType[];
  diagnosisCategories: DiagnosisCategory[];
  roles: Role[];
  users: import('@shared/domain').User[];
  departments: string[];
}

export interface MyActivity extends CaseEvent {
  pathology_no: string;
  case_status: Status;
}

export interface MyActivities {
  list: MyActivity[];
  stats: { total: number; thisMonth: number };
}

/** 登录响应附带的弱口令标记:首登(演示账号)强制改密 */
export interface AuthUser extends User {
  mustChangePw?: boolean;
}
