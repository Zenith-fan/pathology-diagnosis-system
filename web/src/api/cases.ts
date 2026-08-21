import { get, post, put } from './client';
import type { CaseDetail, CaseRow, PageResult } from '../types';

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

export function fetchDashboard(year: number): Promise<import('../types').DashboardData> {
  return get(`/stats/dashboard?year=${year}`);
}
