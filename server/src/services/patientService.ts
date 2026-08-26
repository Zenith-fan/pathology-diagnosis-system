import { db } from '../db';
import { AppError } from '../middleware/error';
import { fmtDateTime } from '../utils/datetime';
import { logger } from '../utils/logger';
import type { ReqUser } from '../types';

export interface PatientRow {
  id: number;
  name: string;
  gender: string;
  age: number;
  age_unit: string;
  created_at: string;
  case_count?: number;
  last_received_at?: string | null;
}

export function listPatients(keyword: string, page: number, pageSize: number): { list: PatientRow[]; total: number } {
  const cond: string[] = [];
  const params: Record<string, unknown> = {};
  if (keyword) {
    // 前缀匹配走索引(idx_patients_name/idx_cases_visit_no)
    cond.push('(p.name LIKE @kw OR EXISTS (SELECT 1 FROM cases c WHERE c.patient_id = p.id AND c.visit_no LIKE @kw))');
    params.kw = `${keyword}%`;
  }
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
  const total = (
    db.prepare(`SELECT COUNT(*) AS n FROM patients p ${where}`).get(params) as { n: number }
  ).n;
  const list = db
    .prepare(
      `SELECT p.*, COUNT(c.id) AS case_count, MAX(c.received_at) AS last_received_at
       FROM patients p LEFT JOIN cases c ON c.patient_id = p.id
       ${where}
       GROUP BY p.id
       ORDER BY p.id DESC
       LIMIT @limit OFFSET @offset`,
    )
    .all({ ...params, limit: pageSize, offset: (page - 1) * pageSize }) as PatientRow[];
  return { list, total };
}

export function getPatient(id: number): { patient: PatientRow; cases: unknown[] } {
  const patient = db.prepare('SELECT * FROM patients WHERE id = ?').get(id) as PatientRow | undefined;
  if (!patient) throw new AppError(404, '患者不存在');
  const cases = db
    .prepare(
      `SELECT c.*, r.diagnosis
       FROM cases c LEFT JOIN reports r ON r.case_id = c.id
       WHERE c.patient_id = ?
       ORDER BY c.received_at DESC`,
    )
    .all(id);
  return { patient, cases };
}

export interface PatientInput {
  name: string;
  gender: string;
  age: number;
  age_unit?: string;
}

export function createPatient(input: PatientInput): PatientRow {
  const info = db
    .prepare('INSERT INTO patients (name, gender, age, age_unit, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(input.name, input.gender, input.age, input.age_unit ?? '岁', fmtDateTime());
  return db.prepare('SELECT * FROM patients WHERE id = ?').get(info.lastInsertRowid) as PatientRow;
}

export function updatePatient(id: number, input: PatientInput): PatientRow {
  const exists = db.prepare('SELECT id FROM patients WHERE id = ?').get(id);
  if (!exists) throw new AppError(404, '患者不存在');
  db.prepare('UPDATE patients SET name = ?, gender = ?, age = ?, age_unit = ? WHERE id = ?').run(
    input.name,
    input.gender,
    input.age,
    input.age_unit ?? '岁',
    id,
  );
  return db.prepare('SELECT * FROM patients WHERE id = ?').get(id) as PatientRow;
}

/** 登记页 AutoComplete：按姓名或住院号/门诊号模糊搜索 */
export function suggestPatients(keyword: string, limit = 10): PatientRow[] {
  const kw = `${keyword}%`; // 前缀匹配走索引
  return db
    .prepare(
      `SELECT DISTINCT p.id, p.name, p.gender, p.age, p.age_unit
       FROM patients p LEFT JOIN cases c ON c.patient_id = p.id
       WHERE p.name LIKE ? OR c.visit_no LIKE ?
       ORDER BY p.id DESC LIMIT ?`,
    )
    .all(kw, kw, limit) as PatientRow[];
}

/**
 * 删除患者(仅管理员)。有送检记录的患者不可删除——病例属医疗记录,
 * 不允许从患者侧级联清除(确需清理时先逐例删除病例,患者随之可删)。
 */
export function deletePatient(id: number, user: ReqUser): void {
  if (user.role !== '管理员') throw new AppError(403, '删除患者仅管理员可操作');
  const row = db.prepare('SELECT id, name FROM patients WHERE id = ?').get(id) as { id: number; name: string } | undefined;
  if (!row) throw new AppError(404, '患者不存在');
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM cases WHERE patient_id = ?').get(id) as { n: number };
  if (n > 0) throw new AppError(409, `该患者有 ${n} 条送检记录，不可删除；请先处理其病例`);
  db.prepare('DELETE FROM patients WHERE id = ?').run(id);
  logger.info({ patientId: id, name: row.name, by: user.username }, '患者已删除');
}
