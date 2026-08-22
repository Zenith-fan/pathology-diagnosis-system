export type Role = '技师' | '初检医师' | '审核医师' | '管理员';
export type Status = '待取材' | '待制片' | '待初诊' | '待审核' | '已签发' | '已作废';
export type SpecimenType = '常规石蜡' | '冰冻切片' | '细胞学' | '免疫组化';
export type DiagnosisCategory = '恶性' | '良性' | '交界性' | '炎症' | '其他';
export type Action = 'sample' | 'prepare' | 'submit-diagnosis' | 'approve' | 'reject' | 'void';

export interface User {
  id: number;
  username: string;
  name: string;
  role: Role;
}

export interface MeUser extends User {
  gender: '男' | '女' | null;
  bio: string;
  avatar: string | null;
  phone: string | null;
  email: string | null;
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

export interface CaseDetail {
  caseRow: CaseRow;
  report: Report;
  events: CaseEvent[];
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
  users: User[];
  departments: string[];
}

export interface PageResult<T> {
  list: T[];
  total: number;
}

export interface MyActivity extends CaseEvent {
  pathology_no: string;
  case_status: Status;
}

export interface MyActivities {
  list: MyActivity[];
  stats: { total: number; thisMonth: number };
}
