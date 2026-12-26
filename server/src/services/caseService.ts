import { db } from '../db';
import fs from 'node:fs';
import path from 'node:path';
import { findTransition, canEditReport, type Action, type Status, type Role, SPECIMEN_TYPES } from '../domain/enums';
import { AppError } from '../middleware/error';
import { fmtDateTime } from '../utils/datetime';
import { normalizeImageList, uploadsDir, STORED_PATH_RE } from '../utils/imageStore';
import { notifyStatusChange } from '../utils/notify';
import { logger } from '../utils/logger';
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
    // 按标本数量预生成取材号行(蜡块号/切片号由技师取材时补填)
    const insertSpec = db.prepare(
      'INSERT INTO specimens (case_id, specimen_no, site, created_at) VALUES (?, ?, ?, ?)',
    );
    for (let i = 1; i <= input.specimenCount; i++) insertSpec.run(caseId, String(i), input.bodySite, now);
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

/** 保存前把当前报告快照进历史版本(内容有实质变化才记) */
function snapshotReportVersion(caseId: number, input: ReportInput, user: ReqUser): void {
  const cur = db.prepare(
    'SELECT gross_description, microscopic_description, diagnosis, remarks, diagnosis_category, gross_images, micro_images FROM reports WHERE case_id = ?',
  ).get(caseId) as Record<string, unknown> | undefined;
  if (!cur) return;
  const next = {
    gross_description: input.grossDescription ?? cur.gross_description,
    microscopic_description: input.microscopicDescription ?? cur.microscopic_description,
    diagnosis: input.diagnosis ?? cur.diagnosis,
    remarks: input.remarks ?? cur.remarks,
    diagnosis_category: input.diagnosisCategory ?? cur.diagnosis_category,
    gross_images: input.grossImages !== undefined ? JSON.parse(normalizeImageList(input.grossImages)) : JSON.parse(cur.gross_images as string),
    micro_images: input.microImages !== undefined ? JSON.parse(normalizeImageList(input.microImages)) : JSON.parse(cur.micro_images as string),
  };
  const changed =
    (next.gross_description !== cur.gross_description) ||
    (next.microscopic_description !== cur.microscopic_description) ||
    (next.diagnosis !== cur.diagnosis) ||
    (next.remarks !== cur.remarks) ||
    (next.diagnosis_category !== cur.diagnosis_category);
  if (!changed) return;
  db.prepare('INSERT INTO report_versions (case_id, snapshot, operator_id, operator_name, created_at) VALUES (?, ?, ?, ?, ?)').run(
    caseId, JSON.stringify(next), user.id, user.name, fmtDateTime(),
  );
}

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
  if (!canEditReport(row.status as Status, user.role as Role)) {
    throw new AppError(403, `当前状态（${row.status}）下您的角色无权编辑报告`);
  }
  snapshotReportVersion(caseId, input, user);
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
      if (!canEditReport(row.status as Status, user.role as Role)) {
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

    if (report) snapshotReportVersion(caseId, report, user);
    db.prepare('UPDATE cases SET status = ?, updated_at = ? WHERE id = ?').run(rule.to, now, caseId);
    insertEvent(caseId, action, row.status as Status, rule.to, user, remark);
    // 站内通知:流向下一状态的责任角色
    const patientName = (db.prepare('SELECT p.name AS n FROM patients p JOIN cases c ON p.id = c.patient_id WHERE c.id = ?').get(caseId) as { n: string }).n;
    notifyStatusChange(caseId, row.pathology_no, rule.to, patientName);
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

/**
 * 物理删除病例(仅管理员,比作废更严格的高危操作)。
 * 事务内级联清理:reports / case_events / specimens / ihc_results / report_versions /
 * 引用该病例的站内信;患者档案保留(可能还有其他病例)。
 * 报告与历史版本快照引用的图片文件在事务提交后从磁盘删除。
 * 删除不可逆且无 case_events 痕迹,操作信息写入服务端日志(含可选原因)。
 */
export function deleteCase(id: number, user: ReqUser, remark = ''): void {
  if (user.role !== '管理员') throw new AppError(403, '删除病例仅管理员可操作');
  const collectImages = (json: unknown, files: string[]): void => {
    if (typeof json !== 'string' || !json) return;
    let list: unknown;
    try {
      list = JSON.parse(json);
    } catch {
      return;
    }
    if (!Array.isArray(list)) return;
    for (const p of list) {
      if (typeof p !== 'string') continue;
      const m = p.match(STORED_PATH_RE);
      if (m) files.push(`${m[1]}.${m[2]}`);
    }
  };
  const txn = db.transaction((): { pathologyNo: string; files: string[] } => {
    const row = db.prepare('SELECT * FROM cases WHERE id = ?').get(id) as CaseRow | undefined;
    if (!row) throw new AppError(404, '病例不存在');
    // 当前报告 + 历史版本快照中引用的图片文件(文件删除放事务外,失败不影响数据一致性)
    const files: string[] = [];
    const rep = db.prepare('SELECT gross_images, micro_images FROM reports WHERE case_id = ?').get(id) as
      | { gross_images: string; micro_images: string }
      | undefined;
    if (rep) {
      collectImages(rep.gross_images, files);
      collectImages(rep.micro_images, files);
    }
    const versions = db
      .prepare('SELECT snapshot FROM report_versions WHERE case_id = ?')
      .all(id) as Array<{ snapshot: string }>;
    for (const v of versions) {
      try {
        const snap = JSON.parse(v.snapshot) as { gross_images?: unknown; micro_images?: unknown };
        collectImages(snap.gross_images, files);
        collectImages(snap.micro_images, files);
      } catch {
        /* 跳过损坏的快照 */
      }
    }
    // AI 图像辅助诊断结果及其落盘图片一并清理
    const aiImages = db
      .prepare('SELECT image_path FROM ai_image_results WHERE case_id = ?')
      .all(id) as Array<{ image_path: string }>;
    for (const img of aiImages) {
      const m = img.image_path.match(STORED_PATH_RE);
      if (m) files.push(`${m[1]}.${m[2]}`);
    }
    for (const table of ['report_deliveries', 'ai_image_results', 'specimens', 'ihc_results', 'report_versions', 'case_events', 'reports']) {
      db.prepare(`DELETE FROM ${table} WHERE case_id = ?`).run(id);
    }
    db.prepare('DELETE FROM messages WHERE case_id = ?').run(id);
    db.prepare('DELETE FROM cases WHERE id = ?').run(id);
    return { pathologyNo: row.pathology_no, files };
  });
  const { pathologyNo, files } = txn();
  for (const f of new Set(files)) {
    try {
      fs.unlinkSync(path.join(uploadsDir, f));
    } catch {
      /* 文件已不存在则忽略 */
    }
  }
  logger.info({ caseId: id, pathologyNo, by: user.username, remark }, '病例已物理删除');
}

export { SPECIMEN_TYPES };
