import type { Role } from './domain/enums';

export interface UserRow {
  id: number;
  username: string;
  password: string;
  name: string;
  role: Role;
  created_at: string;
}

/** 鉴权后挂到 req.user 上的安全用户信息 */
export interface ReqUser {
  id: number;
  username: string;
  name: string;
  role: Role;
}

export interface CaseRow {
  id: number;
  pathology_no: string;
  patient_id: number;
  visit_type: string;
  visit_no: string;
  department: string;
  submitting_doctor: string;
  specimen_type: string;
  body_site: string;
  specimen_count: number;
  clinical_diagnosis: string;
  status: string;
  received_at: string;
  created_at: string;
  updated_at: string;
}

export interface ReportRow {
  id: number;
  case_id: number;
  gross_description: string;
  microscopic_description: string;
  diagnosis: string;
  remarks: string;
  diagnosis_category: string | null;
  preliminary_by_id: number | null;
  preliminary_by_name: string;
  preliminary_at: string | null;
  reviewed_by_id: number | null;
  reviewed_by_name: string;
  reviewed_at: string | null;
  issued_at: string | null;
}

export interface CaseEventRow {
  id: number;
  case_id: number;
  action: string;
  from_status: string | null;
  to_status: string;
  operator_id: number;
  operator_name: string;
  operator_role: string;
  remark: string;
  created_at: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: ReqUser;
    }
  }
}
