import { db } from '../db';
import { findTransition, type Action, type Status, SPECIMEN_TYPES } from '../domain/enums';
import { AppError } from '../middleware/error';
import { fmtDateTime } from '../utils/datetime';
import { normalizeImageList } from '../utils/imageStore';
import type { CaseEventRow, CaseRow, ReportDetailRow, ReqUser, ReportRow } from '../types';

export interface CaseListRow extends CaseRow {
  patient_name: string;
  patient_gender: string;
  patient_age: number;
  patient_age_unit: string;
}

export interface CaseFilters {
  pathologyNo?: string;
  patientName?: string;
  visitNo?: string;
  status?: string; // 支持逗号分隔多个状态
  specimenType?: string;
  dateFrom?: string;
  dateTo?: string;
  page: number;
  pageSize: number;
}

const PATIENT_FIELDS = 'p.name AS patient_name, p.gender AS patient_gender, p.age AS patient_age, p.age_unit AS patient_age_unit';

/** 作废信息（关联子查询，未作废的行为 NULL） */
const VOID_INFO = `
  (SELECT ev.operator_name FROM case_events ev WHERE ev.case_id = c.id AND ev.action = 'void' ORDER BY ev.id DESC LIMIT 1) AS voided_by,
  (SELECT ev.created_at FROM case_events ev WHERE ev.case_id = c.id AND ev.action = 'void' ORDER BY ev.id DESC LIMIT 1) AS voided_at,
  (SELECT ev.remark FROM case_events ev WHERE ev.case_id = c.id AND ev.action = 'void' ORDER BY ev.id DESC LIMIT 1) AS void_remark`;

export function listCases(f: CaseFilters): { list: CaseListRow[]; total: number } {
  const cond: string[] = [];
  const params: Record<string, unknown> = {};
  if (f.pathologyNo) {
    cond.push('c.pathology_no LIKE @pathologyNo');
    params.pathologyNo = `%${f.pathologyNo}%`;
  }
  if (f.patientName) {
    // 前缀匹配(idx_patients_name 索引可用);数据量大后如需包含匹配再引入 FTS5
    cond.push('p.name LIKE @patientName');
    params.patientName = `${f.patientName}%`;
  }
  if (f.visitNo) {
    cond.push('c.visit_no LIKE @visitNo');
    params.visitNo = `%${f.visitNo}%`;
  }
  if (f.status) {
    const statuses = f.status.split(',').filter(Boolean);
    if (statuses.length > 0) {
      cond.push(`c.status IN (${statuses.map((_, i) => `@st${i}`).join(',')})`);
      statuses.forEach((s, i) => (params[`st${i}`] = s));
    }
  }
  if (f.specimenType) {
    cond.push('c.specimen_type = @specimenType');
    params.specimenType = f.specimenType;
  }
  if (f.dateFrom) {
    cond.push("c.received_at >= (@dateFrom || ' 00:00:00')");
    params.dateFrom = f.dateFrom;
  }
  if (f.dateTo) {
    cond.push("c.received_at <= (@dateTo || ' 23:59:59')");
    params.dateTo = f.dateTo;
  }
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';

  const total = (
    db.prepare(`SELECT COUNT(*) AS n FROM cases c JOIN patients p ON p.id = c.patient_id ${where}`).get(params) as {
      n: number;
    }
  ).n;
  const list = db
    .prepare(
      `SELECT c.*, ${PATIENT_FIELDS}, ${VOID_INFO}
       FROM cases c JOIN patients p ON p.id = c.patient_id
       ${where}
       ORDER BY c.received_at DESC, c.id DESC
       LIMIT @limit OFFSET @offset`,
    )
    .all({ ...params, limit: f.pageSize, offset: (f.page - 1) * f.pageSize }) as CaseListRow[];
  return { list, total };
}

export interface CaseDetail {
  caseRow: CaseListRow;
  report: ReportDetailRow;
  events: CaseEventRow[];
}

export function getCaseDetail(id: number): CaseDetail {
  const caseRow = db
    .prepare(
      `SELECT c.*, ${PATIENT_FIELDS}
       FROM cases c JOIN patients p ON p.id = c.patient_id
       WHERE c.id = ?`,
    )
    .get(id) as CaseListRow | undefined;
  if (!caseRow) throw new AppError(404, '病例不存在');
  const row = db.prepare('SELECT * FROM reports WHERE case_id = ?').get(id) as ReportRow;
  const report: ReportDetailRow = {
    ...row,
    gross_images: JSON.parse(row.gross_images || '[]') as string[],
    micro_images: JSON.parse(row.micro_images || '[]') as string[],
  };
  const events = db
    .prepare('SELECT * FROM case_events WHERE case_id = ? ORDER BY created_at ASC, id ASC')
    .all(id) as CaseEventRow[];
  return { caseRow, report, events };
}

export interface CreateCaseInput {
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

function insertEvent(
  caseId: number,
  action: string,
  from: Status | null,
  to: Status,
  user: ReqUser,
  remark: string,
  at?: string,
): void {
  db.prepare(
    `INSERT INTO case_events (case_id, action, from_status, to_status, operator_id, operator_name, operator_role, remark, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(caseId, action, from, to, user.id, user.name, user.role, remark, at ?? fmtDateTime());
}

/** 年内自增病理号：事务内查 MAX 保证原子性（单进程单连接天然无竞态） */
function nextPathologyNo(year: string): string {
  const prefix = `${year}-`;
  const row = db
    .prepare('SELECT MAX(CAST(SUBSTR(pathology_no, 6) AS INTEGER)) AS n FROM cases WHERE pathology_no LIKE ?')
    .get(`${prefix}%`) as { n: number | null };
  return `${prefix}${String((row.n ?? 0) + 1).padStart(5, '0')}`;
}

export function createCase(input: CreateCaseInput, user: ReqUser): CaseDetail {
  const now = fmtDateTime();
  const txn = db.transaction((): number => {
    let patientId = input.patientId;
    if (patientId == null) {
      if (!input.newPatient) throw new AppError(400, '请选择既有患者或填写新患者信息');
      const info = db
        .prepare('INSERT INTO patients (name, gender, age, age_unit, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(input.newPatient.name, input.newPatient.gender, input.newPatient.age, input.newPatient.age_unit ?? '岁', now);
      patientId = Number(info.lastInsertRowid);
    } else {
      const exists = db.prepare('SELECT id FROM patients WHERE id = ?').get(patientId);
      if (!exists) throw new AppError(400, '所选患者不存在');
    }
    const pathologyNo = nextPathologyNo(now.slice(0, 4));
    const info = db
      .prepare(
        `INSERT INTO cases (pathology_no, patient_id, visit_type, visit_no, department, submitting_doctor,
           specimen_type, body_site, specimen_count, clinical_diagnosis, status, received_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '待取材', ?, ?, ?)`,
      )
      .run(
        pathologyNo,
        patientId,
        input.visitType,
        input.visitNo,
        input.department,
        input.submittingDoctor,
        input.specimenType,
        input.bodySite,
        input.specimenCount,
        input.clinicalDiagnosis ?? '',
        now,
        now,
        now,
      );
    const caseId = Number(info.lastInsertRowid);
    db.prepare('INSERT INTO reports (case_id) VALUES (?)').run(caseId);
    insertEvent(caseId, 'register', null, '待取材', user, '');
    return caseId;
  });
  const caseId = txn();
  return getCaseDetail(caseId);
}

export type UpdateCaseInput = Omit<CreateCaseInput, 'patientId' | 'newPatient'>;

export function updateCase(id: number, input: UpdateCaseInput): CaseDetail {
  const row = db.prepare('SELECT * FROM cases WHERE id = ?').get(id) as CaseRow | undefined;
  if (!row) throw new AppError(404, '病例不存在');
  if (row.status !== '待取材') throw new AppError(409, '仅"待取材"状态可修改登记信息');
  db.prepare(
    `UPDATE cases SET visit_type = ?, visit_no = ?, department = ?, submitting_doctor = ?,
       specimen_type = ?, body_site = ?, specimen_count = ?, clinical_diagnosis = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    input.visitType,
    input.visitNo,
    input.department,
    input.submittingDoctor,
    input.specimenType,
    input.bodySite,
    input.specimenCount,
    input.clinicalDiagnosis ?? '',
    fmtDateTime(),
    id,
  );
  return getCaseDetail(id);
}

export interface ReportInput {
  grossDescription?: string;
  microscopicDescription?: string;
  diagnosis?: string;
  remarks?: string;
  diagnosisCategory?: string | null;
  grossImages?: string[];
  microImages?: string[];
}

/** 各状态下有权编辑报告的角色（提交初诊/审核时可随流转一并修改） */
const REPORT_EDITABLE: Record<Status, readonly string[]> = {
  待取材: [],
  待制片: [],
  待初诊: ['初检医师', '管理员'],
  待审核: ['初检医师', '审核医师', '管理员'],
  已签发: [],
  已作废: [],
};

function applyReport(caseId: number, input: ReportInput): void {
  db.prepare(
    `UPDATE reports SET
       gross_description = COALESCE(?, gross_description),
       microscopic_description = COALESCE(?, microscopic_description),
       diagnosis = COALESCE(?, diagnosis),
       remarks = COALESCE(?, remarks),
       diagnosis_category = COALESCE(?, diagnosis_category),
       gross_images = COALESCE(?, gross_images),
       micro_images = COALESCE(?, micro_images)
     WHERE case_id = ?`,
  ).run(
    input.grossDescription ?? null,
    input.microscopicDescription ?? null,
    input.diagnosis ?? null,
    input.remarks ?? null,
    input.diagnosisCategory ?? null,
    // dataURL 落盘换路径;已存路径校验保留(库中只存 /api/uploads/<名>)
    input.grossImages !== undefined ? normalizeImageList(input.grossImages) : null,
    input.microImages !== undefined ? normalizeImageList(input.microImages) : null,
    caseId,
  );
}

export function saveReportDraft(caseId: number, input: ReportInput, user: ReqUser): CaseDetail {
  const row = db.prepare('SELECT * FROM cases WHERE id = ?').get(caseId) as CaseRow | undefined;
  if (!row) throw new AppError(404, '病例不存在');
  const allowed = REPORT_EDITABLE[row.status as Status];
  if (!allowed.includes(user.role)) {
    throw new AppError(403, `当前状态（${row.status}）下您的角色无权编辑报告`);
  }
  applyReport(caseId, input);
  insertEvent(caseId, 'report-save', row.status as Status, row.status as Status, user, '');
  return getCaseDetail(caseId);
}

export function transitionCase(
  caseId: number,
  action: Action,
  remark: string,
  report: ReportInput | undefined,
  user: ReqUser,
): CaseDetail {
  const txn = db.transaction((): void => {
    const row = db.prepare('SELECT * FROM cases WHERE id = ?').get(caseId) as CaseRow | undefined;
    if (!row) throw new AppError(404, '病例不存在');

    const rule = findTransition(row.status as Status, action);
    if (!rule) throw new AppError(409, `当前状态（${row.status}）不允许执行该操作`);
    if (!rule.roles.includes(user.role as never)) {
      throw new AppError(403, `该操作需要角色：${rule.roles.join(' / ')}`);
    }
    if (rule.requireRemark && !remark.trim()) {
      throw new AppError(400, action === 'void' ? '作废必须填写原因' : '退回必须填写原因');
    }

    if (report) {
      const allowed = REPORT_EDITABLE[row.status as Status];
      if (!allowed.includes(user.role)) {
        throw new AppError(403, `当前状态（${row.status}）下您的角色无权编辑报告`);
      }
      applyReport(caseId, report);
    }

    const now = fmtDateTime();
    if (action === 'submit-diagnosis') {
      const rep = db
        .prepare('SELECT diagnosis, diagnosis_category FROM reports WHERE case_id = ?')
        .get(caseId) as { diagnosis: string; diagnosis_category: string | null };
      if (!rep.diagnosis.trim()) throw new AppError(400, '提交初诊前必须填写病理诊断');
      if (!rep.diagnosis_category) throw new AppError(400, '提交初诊前必须选择诊断分类');
      db.prepare(
        'UPDATE reports SET preliminary_by_id = ?, preliminary_by_name = ?, preliminary_at = ? WHERE case_id = ?',
      ).run(user.id, user.name, now, caseId);
    }
    if (action === 'approve') {
      const rep = db.prepare('SELECT diagnosis FROM reports WHERE case_id = ?').get(caseId) as { diagnosis: string };
      if (!rep.diagnosis.trim()) throw new AppError(400, '签发前必须存在病理诊断');
      db.prepare(
        'UPDATE reports SET reviewed_by_id = ?, reviewed_by_name = ?, reviewed_at = ?, issued_at = ? WHERE case_id = ?',
      ).run(user.id, user.name, now, now, caseId);
    }

    db.prepare('UPDATE cases SET status = ?, updated_at = ? WHERE id = ?').run(rule.to, now, caseId);
    insertEvent(caseId, action, row.status as Status, rule.to, user, remark);
  });
  txn();
  return getCaseDetail(caseId);
}

/** 供 meta：历史送检科室 */
export function listDepartments(): string[] {
  return (db.prepare('SELECT DISTINCT department FROM cases ORDER BY department').all() as Array<{ department: string }>).map(
    (r) => r.department,
  );
}

export { SPECIMEN_TYPES };
