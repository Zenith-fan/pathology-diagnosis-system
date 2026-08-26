import { del, get, post, put } from './client';
import type { PageResult, Patient, PatientCaseItem } from '../types';

export function fetchPatients(keyword: string, page = 1, pageSize = 20): Promise<PageResult<Patient>> {
  return get(`/patients?keyword=${encodeURIComponent(keyword)}&page=${page}&pageSize=${pageSize}`);
}

export function suggestPatients(keyword: string): Promise<{ list: Patient[] }> {
  return get(`/patients/suggest?keyword=${encodeURIComponent(keyword)}`);
}

export function fetchPatient(id: number): Promise<{ patient: Patient; cases: PatientCaseItem[] }> {
  return get(`/patients/${id}`);
}

export interface PatientPayload {
  name: string;
  gender: string;
  age: number;
  age_unit?: string;
}

export function createPatient(payload: PatientPayload): Promise<Patient> {
  return post('/patients', payload);
}

export function updatePatient(id: number, payload: PatientPayload): Promise<Patient> {
  return put(`/patients/${id}`, payload);
}

/** 删除患者(仅管理员;有送检记录的患者后端会拒绝) */
export function deletePatient(id: number): Promise<{ message: string }> {
  return del(`/patients/${id}`);
}
