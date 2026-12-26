import { del, get, getToken, post, put } from './client';
import type { AutoReportDraftResult, CaseDetail, CaseRow, PageResult, ReportDelivery } from '../types';

export interface CaseQuery {
  pathologyNo?: string;
  patientName?: string;
  visitNo?: string;
  status?: string;
  specimenType?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
}

export function toQueryString(q: CaseQuery): string {
  const p = new URLSearchParams();
  Object.entries(q).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  });
  const s = p.toString();
  return s ? `?${s}` : '';
}

export function fetchCases(q: CaseQuery): Promise<PageResult<CaseRow>> {
  return get(`/cases${toQueryString(q)}`);
}

export function fetchCaseDetail(id: number | string): Promise<CaseDetail> {
  return get(`/cases/${id}`);
}

export interface CreateCasePayload {
  patientId?: number;
  newPatient?: { name: string; gender: string; age: number; age_unit?: string };
  visitType: string;
  visitNo: string;
  department: string;
  submittingDoctor: string;
  specimenType: string;
  bodySite: string;
  specimenCount: number;
  clinicalDiagnosis?: string;
}

export function createCase(payload: CreateCasePayload): Promise<CaseDetail> {
  return post('/cases', payload);
}

export interface ReportPayload {
  grossDescription?: string;
  microscopicDescription?: string;
  diagnosis?: string;
  remarks?: string;
  diagnosisCategory?: string | null;
}

export function saveReport(id: number, payload: ReportPayload): Promise<CaseDetail> {
  return put(`/cases/${id}/report`, payload);
}

export function transition(
  id: number,
  action: string,
  options: { remark?: string; report?: ReportPayload } = {},
): Promise<CaseDetail> {
  return post(`/cases/${id}/transitions`, { action, ...options });
}

/** 物理删除病例(仅管理员);remark 为可选删除原因,服务端记日志 */
export function deleteCase(id: number, remark?: string): Promise<{ message: string }> {
  return del(`/cases/${id}`, remark ? { remark } : undefined);
}

export function fetchDashboard(year: number): Promise<import('../types').DashboardData> {
  return get(`/stats/dashboard?year=${year}`);
}

/* ---------------- 标本(取材号/蜡块号/切片号) ---------------- */

export interface SpecimenRow {
  id: number;
  case_id: number;
  specimen_no: string;
  block_no: string;
  slide_no: string;
  site: string;
  note: string;
  created_at: string;
}

export function fetchSpecimens(caseId: number): Promise<{ list: SpecimenRow[] }> {
  return get(`/cases/${caseId}/specimens`);
}
export function addSpecimen(caseId: number, body: Partial<SpecimenRow>): Promise<{ item: SpecimenRow }> {
  return post(`/cases/${caseId}/specimens`, body);
}
export function updateSpecimen(caseId: number, id: number, body: Partial<SpecimenRow>): Promise<{ item: SpecimenRow }> {
  return put(`/cases/${caseId}/specimens/${id}`, body);
}
export function deleteSpecimen(caseId: number, id: number): Promise<{ message: string }> {
  return del(`/cases/${caseId}/specimens/${id}`);
}

/* ---------------- 免疫组化结果 ---------------- */

export interface IhcRow {
  id: number;
  case_id: number;
  antibody: string;
  positive_rate: string;
  intensity: string;
  location: string;
  created_at: string;
}

export function fetchIhc(caseId: number): Promise<{ list: IhcRow[] }> {
  return get(`/cases/${caseId}/ihc`);
}
export function addIhc(caseId: number, body: Partial<IhcRow>): Promise<{ item: IhcRow }> {
  return post(`/cases/${caseId}/ihc`, body);
}
export function updateIhc(caseId: number, id: number, body: Partial<IhcRow>): Promise<{ item: IhcRow }> {
  return put(`/cases/${caseId}/ihc/${id}`, body);
}
export function deleteIhc(caseId: number, id: number): Promise<{ message: string }> {
  return del(`/cases/${caseId}/ihc/${id}`);
}

/* ---------------- 报告历史版本 ---------------- */

export interface ReportVersion {
  id: number;
  operator_name: string;
  created_at: string;
  snapshot: {
    gross_description: string;
    microscopic_description: string;
    diagnosis: string;
    remarks: string;
    diagnosis_category: string | null;
  };
}

export function fetchReportVersions(caseId: number): Promise<{ list: ReportVersion[] }> {
  return get(`/cases/${caseId}/report/versions`);
}

/* ---------------- 导出 ---------------- */

/** 按当前筛选导出病例 CSV(带 BOM,Excel 直接打开);鉴权经 fetch 头 */
export async function exportCasesCsv(query: string): Promise<void> {
  const token = getToken();
  const res = await fetch(`/api/cases/export${query}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error('导出失败');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `病例导出-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}


/* ---------------- 报告自动草稿与发送 ---------------- */

export function autoReportDraft(caseId: number): Promise<AutoReportDraftResult> {
  return post(`/cases/${caseId}/report/auto-draft`);
}

export function fetchReportDeliveries(caseId: number): Promise<{ list: ReportDelivery[] }> {
  return get(`/cases/${caseId}/report/deliveries`);
}

export function sendReportDelivery(
  caseId: number,
  payload: { recipientUserIds: number[]; message?: string },
): Promise<{ list: ReportDelivery[] }> {
  return post(`/cases/${caseId}/report/deliveries/send`, payload);
}
