import { db } from '../db';
import { AppError } from '../middleware/error';
import type { ReqUser } from '../types';
import type { AutoReportDraftResult, DiagnosisCategory } from '../domain/enums';
import { canEditReport } from '../domain/enums';
import { aiDiagnosisDraft, aiReportDraft, loadAiConfig } from './aiService';
import { logger } from '../utils/logger';

const ALLOWED_CATEGORIES: ReadonlySet<string> = new Set(['恶性', '良性', '交界性', '炎症', '其他']);

interface DraftCaseRow {
  id: number;
  status: string;
  pathology_no: string;
  body_site: string;
  specimen_type: string;
  clinical_diagnosis: string;
}

interface DraftReportRow {
  gross_description: string;
  microscopic_description: string;
  micro_images: string;
}

function templateDraft(row: DraftCaseRow, notice: string): AutoReportDraftResult {
  const site = row.body_site.trim() || '送检部位';
  const type = row.specimen_type.trim() || '标本';
  return {
    grossDescription: `送检${site}${type}标本，肉眼见组织X块，大小X×X×X cm，切面灰白质中，全部取材。（请按实际所见修改）`,
    microscopicDescription: '镜下见组织学结构，细胞形态及排列需结合临床与切片描述（请按实际所见修改）',
    diagnosis: '（请结合镜下所见及临床信息填写病理诊断）',
    remarks: '',
    diagnosisCategory: null,
    source: 'template',
    notice,
  };
}

function parseImages(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string').slice(0, 3) : [];
  } catch {
    return [];
  }
}

/**
 * 一键生成完整报告草稿：只返回内容，不自动保存、不自动签发，也不覆盖报告图片。
 * 有 AI 配置时调用 AI；未配置或调用失败时返回明确标注的模板草稿。
 */
export async function autoReportDraft(caseId: number, user: ReqUser): Promise<AutoReportDraftResult> {
  const row = db
    .prepare(
      `SELECT c.id, c.status, c.pathology_no, c.body_site, c.specimen_type, c.clinical_diagnosis
       FROM cases c WHERE c.id = ?`,
    )
    .get(caseId) as DraftCaseRow | undefined;
  if (!row) throw new AppError(404, '病例不存在');
  if (!canEditReport(row.status as never, user.role)) {
    throw new AppError(403, '当前状态或角色无权生成报告草稿');
  }

  const report = db
    .prepare('SELECT gross_description, microscopic_description, micro_images FROM reports WHERE case_id = ?')
    .get(caseId) as DraftReportRow | undefined;

  if (!loadAiConfig()) {
    return templateDraft(row, '当前未配置 AI 模型，已返回模板草稿，请手动补充并核实。');
  }

  try {
    const context = `取材部位：${row.body_site || '未提供'}；标本类型：${row.specimen_type || '未提供'}；临床诊断：${row.clinical_diagnosis || '未提供'}。不得编造未提供的具体大小、数量或诊断结论。`;
    const grossDescription = await aiReportDraft(caseId, 'gross', context);
    const microscopicDescription = await aiReportDraft(caseId, 'micro', context);
    const images = report ? parseImages(report.micro_images) : [];
    const diagnosisResult = await aiDiagnosisDraft(
      caseId,
      { grossDescription, microscopicDescription },
      images.length > 0 ? images : undefined,
    );
    const category =
      diagnosisResult.category && ALLOWED_CATEGORIES.has(diagnosisResult.category)
        ? (diagnosisResult.category as DiagnosisCategory)
        : null;
    return {
      grossDescription,
      microscopicDescription,
      diagnosis: diagnosisResult.draft,
      remarks: diagnosisResult.remark,
      diagnosisCategory: category,
      source: 'ai',
      notice: 'AI 草稿仅供辅助参考，请病理医师逐项核实、修改后再保存或提交。',
    };
  } catch (e) {
    logger.warn({ err: e instanceof Error ? e.message : String(e), caseId }, '自动报告草稿 AI 调用失败，回退模板');
    return templateDraft(row, 'AI 模型调用失败，已回退为模板草稿，请手动补充并核实。');
  }
}
